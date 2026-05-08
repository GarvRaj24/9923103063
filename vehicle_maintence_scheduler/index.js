const express = require('express');
const fetch = require('node-fetch');
const { Log, requestLogger } = require('../logging_middleware');

const app = express();
const PORT = 3000;
const BASE_URL = 'http://4.224.186.213/evaluation-service';
const API_HEADERS = { 'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJNYXBDbGFpbXMiOnsiYXVkIjoiaHR0cDovLzIwLjI0NC41Ni4xNDQvZXZhbHVhdGlvbi1zZXJ2aWNlIiwiZW1haWwiOiI5OTIzMTAzMDYzQG1haWwuamlpdC5hYy5pbiIsImV4cCI6MTc3ODIzNTMyOCwiaWF0IjoxNzc4MjM0NDI4LCJpc3MiOiJBZmZvcmQgTWVkaWNhbCBUZWNobm9sb2dpZXMgUHJpdmF0ZSBMaW1pdGVkIiwianRpIjoiMjJmOWY3M2ItYjQ4NC00MTM2LWI5YzQtYjhjZTg2YmVkZjA2IiwibG9jYWxlIjoiZW4tSU4iLCJuYW1lIjoiZ2FydiByYWoiLCJzdWIiOiIzMDg3Y2E4ZC00MjlmLTRkYjItYWEwNC02OTE3ZDRlMzQ0OGIifSwiZW1haWwiOiI5OTIzMTAzMDYzQG1haWwuamlpdC5hYy5pbiIsIm5hbWUiOiJnYXJ2IHJhaiIsInJvbGxObyI6Ijk5MjMxMDMwNjMiLCJhY2Nlc3NDb2RlIjoiTWRwcmhFIiwiY2xpZW50SUQiOiIzMDg3Y2E4ZC00MjlmLTRkYjItYWEwNC02OTE3ZDRlMzQ0OGIiLCJjbGllbnRTZWNyZXQiOiJyR2FkY2RKbXJtV21rSFBkIn0.8ip5qME1FZQTNYNbyPW3M_n9TcsNJjdzXXx_eh_VwVk' }; 

app.use(requestLogger);

function solveScheduling(capacity, tasks) {
    const n = tasks.length;
    const dp = Array.from({ length: n + 1 }, () => Array(capacity + 1).fill(0));

    for (let i = 1; i <= n; i++) {
        const { Duration, Impact } = tasks[i - 1];
        for (let w = 0; w <= capacity; w++) {
            if (Duration <= w) {
                dp[i][w] = Math.max(Impact + dp[i - 1][w - Duration], dp[i - 1][w]);
            } else {
                dp[i][w] = dp[i - 1][w];
            }
        }
    }

    let res = dp[n][capacity];
    let w = capacity;
    const selectedTasks = [];

    for (let i = n; i > 0 && res > 0; i--) {
        if (res !== dp[i - 1][w]) {
            selectedTasks.push(tasks[i - 1].TaskID);
            res -= tasks[i - 1].Impact;
            w -= tasks[i - 1].Duration;
        }
    }
    return { maxImpact: dp[n][capacity], selectedTasks };
}

app.get('/schedule/:depotId', async (req, res) => {
    try {
        const requestedDepotId = parseInt(req.params.depotId);

        const depotRes = await fetch(`${BASE_URL}/depots`, { headers: API_HEADERS });
        const depotData = await depotRes.json();
        const depot = depotData.depots.find(d => d.ID === requestedDepotId);

        if (!depot) {
            Log("backend", "error", "handler", `Depot ID ${requestedDepotId} not found`);
            return res.status(404).json({ error: "Depot not found" });
        }

        const vehicleRes = await fetch(`${BASE_URL}/vehicles`, { headers: API_HEADERS });
        const vehicleData = await vehicleRes.json();

        Log("backend", "debug", "service", `Calculating schedule for Depot ${depot.ID} with capacity ${depot.MechanicHours}`);

        const scheduleResult = solveScheduling(depot.MechanicHours, vehicleData.vehicles);

        Log("backend", "info", "controller", `Successfully scheduled ${scheduleResult.selectedTasks.length} tasks for Depot ${depot.ID}`);

        res.json({
            depotID: depot.ID,
            availableMechanicHours: depot.MechanicHours,
            totalOperationalImpact: scheduleResult.maxImpact,
            servicedVehicles: scheduleResult.selectedTasks
        });

    } catch (error) {
        Log("backend", "fatal", "handler", `Server crash during scheduling: ${error.message}`);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

app.listen(PORT, () => console.log(`Vehicle Service running on port ${PORT}`));