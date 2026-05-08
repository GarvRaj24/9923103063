const fetch = require('node-fetch');

const ACCESS_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJNYXBDbGFpbXMiOnsiYXVkIjoiaHR0cDovLzIwLjI0NC41Ni4xNDQvZXZhbHVhdGlvbi1zZXJ2aWNlIiwiZW1haWwiOiI5OTIzMTAzMDYzQG1haWwuamlpdC5hYy5pbiIsImV4cCI6MTc3ODIzNTMyOCwiaWF0IjoxNzc4MjM0NDI4LCJpc3MiOiJBZmZvcmQgTWVkaWNhbCBUZWNobm9sb2dpZXMgUHJpdmF0ZSBMaW1pdGVkIiwianRpIjoiMjJmOWY3M2ItYjQ4NC00MTM2LWI5YzQtYjhjZTg2YmVkZjA2IiwibG9jYWxlIjoiZW4tSU4iLCJuYW1lIjoiZ2FydiByYWoiLCJzdWIiOiIzMDg3Y2E4ZC00MjlmLTRkYjItYWEwNC02OTE3ZDRlMzQ0OGIifSwiZW1haWwiOiI5OTIzMTAzMDYzQG1haWwuamlpdC5hYy5pbiIsIm5hbWUiOiJnYXJ2IHJhaiIsInJvbGxObyI6Ijk5MjMxMDMwNjMiLCJhY2Nlc3NDb2RlIjoiTWRwcmhFIiwiY2xpZW50SUQiOiIzMDg3Y2E4ZC00MjlmLTRkYjItYWEwNC02OTE3ZDRlMzQ0OGIiLCJjbGllbnRTZWNyZXQiOiJyR2FkY2RKbXJtV21rSFBkIn0.8ip5qME1FZQTNYNbyPW3M_n9TcsNJjdzXXx_eh_VwVk"; 
const LOG_API = "http://4.224.186.213/evaluation-service/logs";

async function Log(stack, level, pkg, message) {
    try {
        const payload = {
            stack: stack,
            level: level,
            package: pkg, 
            message: message
        };

        const response = await fetch(LOG_API, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${ACCESS_TOKEN}`
            },
            body: JSON.stringify(payload)
        });

        if (response.ok) {
            const data = await response.json();
            console.log(`[Remote Log Success] ID: ${data.logID} | ${level.toUpperCase()}: ${message}`);
        } else {
            console.error(`[Remote Log Failed] Status: ${response.status}`);
        }
    } catch (err) {
        console.error("Error pushing log to evaluation server:", err.message);
    }
}

const requestLogger = (req, res, next) => {
    Log("backend", "info", "route", `Incoming ${req.method} request to ${req.originalUrl}`);
    next();
};

module.exports = { Log, requestLogger };