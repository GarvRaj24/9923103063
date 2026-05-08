# Notification System Design

---

## Stage 1 — Core Actions & REST API

### Core Actions

The notification platform supports three core actions for real-time updates to logged-in users:

- **Fetch Notifications** — Retrieve a paginated list of notifications for a specific student.
- **Create Notification** — Publish a new notification (Placement, Event, or Result) to a student or group.
- **Update Status** — Mark a specific notification as "read" to remove it from the unread count.

### REST API Endpoints & Contracts

#### 1. Fetch Notifications

**`GET /api/v1/notifications`**

| Component | Value |
|-----------|-------|
| Headers | `Authorization: Bearer <token>`, `Content-Type: application/json` |
| Query Params | `?page=1&limit=20` |

**Response `200 OK`:**
```json
{
  "data": [
    {
      "id": "uuid",
      "type": "Placement",
      "message": "Infosys Campus Drive Scheduled",
      "isRead": false,
      "timestamp": "2026-04-22T17:51:18Z"
    }
  ],
  "meta": { "totalUnread": 5, "page": 1 }
}
```

#### 2. Mark as Read

**`PATCH /api/v1/notifications/:id/read`**

| Component | Value |
|-----------|-------|
| Headers | `Authorization: Bearer <token>` |
| Request Body | `{}` *(action implied by URL route)* |

**Response `200 OK`:**
```json
{
  "success": true,
  "message": "Notification marked as read"
}
```

### Real-Time Mechanism Design

To avoid constant HTTP polling, the platform uses **WebSockets** (e.g., Socket.io):

1. User logs in → establishes a persistent WebSocket connection.
2. A new notification is generated → backend publishes it to a **Redis Pub/Sub** channel.
3. The WebSocket server pushes the payload directly to the connected client.

---

## Stage 2 — Persistent Storage

### Choice: PostgreSQL

**Reasoning:** Notifications require strict data integrity and consistency — particularly for the `isRead` boolean state. Relational databases excel at transactional guarantees (ACID compliance). The uniform data structure (Student ID, Type, Message, Timestamp) also makes a structured schema ideal.

### Database Schema

```sql
CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id INT NOT NULL,
    notification_type VARCHAR(50) CHECK (notification_type IN ('Event', 'Result', 'Placement')),
    message TEXT NOT NULL,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### Data Volume Problems & Solutions

At millions of rows, the primary issues are degraded read performance and increased storage costs.

| Solution | Description |
|----------|-------------|
| **Indexing** | Create composite indexes on frequently queried columns (e.g., `student_id` + `is_read`). |
| **Data Partitioning** | Partition the table by date (e.g., monthly) so older data doesn't slow queries for recent records. |
| **Archiving** | Move notifications older than 6 months to cold storage (e.g., AWS S3) to keep the active DB lean. |

---

## Stage 3 — Query Optimization

### The Problem

The naive query performs a **Sequential Scan** (full table scan) across 5,000,000 rows — O(N) linear time — to find a specific student's unread notifications.

### Why Indexing Every Column Is Wrong

Adding indexes to every column is poor practice. While it may marginally speed up reads, it **drastically degrades write performance** (INSERT/UPDATE), since every index must be recalculated on each write. It also wastes significant disk space.

### The Fix

A **composite index** tailored to the query's `WHERE` and `ORDER BY` clauses:

```sql
CREATE INDEX idx_student_unread ON notifications (student_id, is_read, created_at DESC);
```

This changes lookup complexity from **O(N)** to **O(log N)**, allowing the database engine to jump directly to relevant records.

### SQL Query — Placement Notifications (Last 7 Days)

```sql
SELECT DISTINCT student_id
FROM notifications
WHERE notification_type = 'Placement'
  AND created_at >= NOW() - INTERVAL '7 days';
```

---

## Stage 4 — Performance & Caching

### The Problem: Thundering Herd

Fetching notifications dynamically from the database on every page load for every student overwhelms connection pools and CPU resources.

### Strategies & Trade-offs

#### Caching (Redis)
- **Strategy:** Store `unread_count` and `top_10_recent_notifications` for active students in Redis. The frontend hits the in-memory cache instead of the DB.
- **Trade-off:** Increases architectural complexity. Cache invalidation must be perfectly synchronized with DB updates, otherwise students see stale data.

#### Pagination / Infinite Scroll
- **Strategy:** Never fetch all unread notifications — only query `LIMIT 10 OFFSET 0`.
- **Trade-off:** DB is still queried on load, but payload sizes and server memory consumption are drastically reduced.

#### API Rate Limiting & Debouncing
- **Strategy:** Limit how often a client can call the notifications endpoint.
- **Trade-off:** Protects the backend, but may degrade UX if users expect instant updates while navigating quickly.

---

## Stage 5 — Bulk Notifications at Scale

### Shortcomings of a Synchronous Implementation

| Problem | Impact |
|---------|--------|
| **No Fault Tolerance** | If `send_email()` fails on student #200, the remaining 49,800 never get notified. |
| **Severe Latency** | At ~200ms per email, 50,000 emails sent sequentially takes **over 2.5 hours**. The browser will time out. |
| **Database Locking** | 50,000 sequential `INSERT` statements lock DB resources, degrading the platform for all users. |

### Redesign: Asynchronous Message Broker Pattern

Using **RabbitMQ**, **Kafka**, or **AWS SQS**:

1. HR clicks "Notify All".
2. Backend **instantly returns** `"Success: Notifications Queued"` to the UI.
3. Backend pushes a single broadcast task to the **Message Queue**.
4. Independent **Worker Nodes** pick up chunks of the task — bulk inserting to the DB and processing emails concurrently.
5. Failed emails are sent to a **Dead Letter Queue (DLQ)** for automatic retries.

### Revised Pseudocode

```python
function notify_all_api(student_ids: array, message: string):
    message_queue.push(topic="bulk_notification", payload={
        "student_ids": student_ids,
        "message": message
    })
    return "Notifications have been queued and are sending."


function process_bulk_notification(job_payload):
    student_ids = job_payload.student_ids
    message = job_payload.message

    db.bulk_insert_notifications(student_ids, message)

    websocket_server.broadcast_to_users(student_ids, message)

    for student_id in student_ids:
        try:
            async_send_email(student_id, message)
        except EmailServiceError:
            retry_queue.push(student_id, message)
```

---

## Stage 6 — Priority Inbox

### Priority Scoring

Notifications are ranked by two dimensions: **Weight** and **Recency**.

| Type | Weight |
|------|--------|
| Placement | 3 |
| Result | 2 |
| Event | 1 |

**Sorting Logic:** Primary sort by weight (descending). Ties broken by timestamp (descending — newer first).

### Maintaining the Top *n* Efficiently

Re-sorting the entire notification list on every new arrival is **O(N log N)** — inefficient at scale. Instead, a **Min-Heap of size *n*** is used in memory (or a Redis Sorted Set):

1. The heap stores the current top 10 notifications sorted by priority score.
2. When a new notification arrives, its priority score is calculated.
3. If its score exceeds the **lowest score in the heap** (the root), the root is removed and the new notification is inserted.

Heap insertion/replacement runs in **O(log n)** time. Since *n* is small (e.g., 10), maintaining the priority inbox operates in effectively **O(1) constant time**.