# Repair Shop Order Tracker — Team 02
Intro to Cloud Computing, BUE. Shahd Moharam (Service 1 — Repair Order Lifecycle & Quotation),
Engy Oraby (Service 2 — Customer Portal & Notifications), Jomana Hany (Service 3 — Technician
Assignment & Workload).

## Architecture
Three-layer, event-driven app: HTML/CSS/JS frontend on Cloudflare Pages → Cloudflare Tunnel →
API Gateway + Lambda on Floci (AWS emulator) → Neon Postgres, S3, DynamoDB, SNS/SQS, SES,
EventBridge. Diagrams and the UI style guide are in docs/design/.

## Run locally
1. Copy `.env.example` to `.env` and fill in the values (ask the team privately — never commit .env).
2. Start Floci: `docker compose up`
3. Shared helpers (once, and after each pull that changes them): `cd services/shared && npm install && npm test`
4. Each service: `cd services/<name> && npm install && npm run dev`
5. Frontend: serve `frontend/` on port 5500

## Ports
orders 3001 • portal 3002 • technicians 3003 • frontend 5500 • Floci 4566

## Branching
`main` is always the working version. Work on `feature/<service>-<task>` branches and open a
pull request using the template. Use merge commits (no squash) so everyone's commits stay visible.
