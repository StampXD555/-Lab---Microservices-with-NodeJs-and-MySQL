# Microservices LAB (Node.js + MySQL)

A small online shop built as microservices, with an API Gateway (`:8080`) as the only entry point.

| Service | Port | Database |
| --- | --- | --- |
| gateway | 8080 | none |
| product-service | 3001 | product_db |
| cart-service | 3002 | cart_db |
| order-service | 3003 | order_db |

## Run with Docker Compose

Requires Docker Desktop and Node.js 20 or newer.

```bash
docker compose up -d --build
docker compose ps          # wait until every container is healthy
node tests/e2e.mjs         # 26 passed = all levels complete
```

## Run on Windows with a double-click

`run-lab.bat` starts the system, runs `tests/e2e.mjs`, then runs the 5 experiments of Step 5.6. Results are saved in `results/`.

- If Docker is running, it uses Docker Compose.
- If Docker is not installed, it runs the services directly with the local MySQL (the first run asks for the root password to create the databases).

## Changes from the starter kit

- The MySQL host port is 13306 instead of 3307, to avoid a clash with another program.
- `db.js` sets `allowPublicKeyRetrieval: true`, because mysql2 3.26 and later requires it when TLS is not used (private Docker network only).
- Cart calls Product with a 600 ms timeout and 1 retry, so it can answer with `degraded: true` before Order and the Gateway time out.

## Demo accounts

`alice / alice123`, `bob / bob123` (user) and `admin / admin123` (admin)

All sample requests are in `postman_collection.json`.
