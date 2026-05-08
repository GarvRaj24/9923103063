const express = require('express');
const fetch = require('node-fetch');

const { Log, requestLogger } = require('../logging_middleware');

const app = express();
const PORT = 3001;
const NOTIFICATION_API = 'http://4.224.186.213/evaluation-service/notifications';
const API_HEADERS = { 'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJNYXBDbGFpbXMiOnsiYXVkIjoiaHR0cDovLzIwLjI0NC41Ni4xNDQvZXZhbHVhdGlvbi1zZXJ2aWNlIiwiZW1haWwiOiI5OTIzMTAzMDYzQG1haWwuamlpdC5hYy5pbiIsImV4cCI6MTc3ODIzNTMyOCwiaWF0IjoxNzc4MjM0NDI4LCJpc3MiOiJBZmZvcmQgTWVkaWNhbCBUZWNobm9sb2dpZXMgUHJpdmF0ZSBMaW1pdGVkIiwianRpIjoiMjJmOWY3M2ItYjQ4NC00MTM2LWI5YzQtYjhjZTg2YmVkZjA2IiwibG9jYWxlIjoiZW4tSU4iLCJuYW1lIjoiZ2FydiByYWoiLCJzdWIiOiIzMDg3Y2E4ZC00MjlmLTRkYjItYWEwNC02OTE3ZDRlMzQ0OGIifSwiZW1haWwiOiI5OTIzMTAzMDYzQG1haWwuamlpdC5hYy5pbiIsIm5hbWUiOiJnYXJ2IHJhaiIsInJvbGxObyI6Ijk5MjMxMDMwNjMiLCJhY2Nlc3NDb2RlIjoiTWRwcmhFIiwiY2xpZW50SUQiOiIzMDg3Y2E4ZC00MjlmLTRkYjItYWEwNC02OTE3ZDRlMzQ0OGIiLCJjbGllbnRTZWNyZXQiOiJyR2FkY2RKbXJtV21rSFBkIn0.8ip5qME1FZQTNYNbyPW3M_n9TcsNJjdzXXx_eh_VwVk' };

app.use(requestLogger);

const PRIORITY_WEIGHTS = { "Placement": 3, "Result": 2, "Event": 1 };

app.get('/priority-inbox', async (req, res) => {
    try {
        const response = await fetch(NOTIFICATION_API, { headers: API_HEADERS });
        if (!response.ok) throw new Error("Failed to fetch from test server");
        
        const data = await response.json();
        
        Log("backend", "debug", "service", `Fetched ${data.notifications.length} raw notifications to sort.`);

        const sorted = data.notifications.sort((a, b) => {
            const weightA = PRIORITY_WEIGHTS[a.Type] || 0;
            const weightB = PRIORITY_WEIGHTS[b.Type] || 0;
            if (weightB !== weightA) return weightB - weightA; 
            return new Date(b.Timestamp) - new Date(a.Timestamp);
        });

        const n = parseInt(req.query.n) || 10;
        
        Log("backend", "info", "controller", `Successfully returned top ${n} priority notifications`);
        
        res.json(sorted.slice(0, n));

    } catch (err) {
        Log("backend", "error", "handler", `Failed priority inbox generation: ${err.message}`);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

app.listen(PORT, () => console.log(`Notification Service running on port ${PORT}`));