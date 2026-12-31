# CineVault

A movie and series streaming web application featuring a public catalog, user wallet & subscription system, video playback, and an admin management panel.

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query
- **Backend:** Express, TypeScript, Prisma ORM, PostgreSQL, Zod
- **Storage:** S3-compatible object storage or local storage

## Project Structure

```text
CineVault/
├── frontend/           # User interface & Admin dashboard
├── backend/            # REST API, authentication, streaming & database
└── docker-compose.yml  # Optional local S3-compatible storage
```

## Getting Started

### Prerequisites

- Node.js 20+
- PostgreSQL
- Docker *(optional, for local S3 storage)*

### 1. Backend

```bash
cd backend
cp .env.example .env
# Update .env with your local database, JWT secret, and storage settings

npm install
npx prisma generate
npx prisma db push
npm run dev
```

### 2. Frontend

```bash
cd frontend
cp .env.example .env
# Configure API base URL and optional OAuth client ID

npm install
npm run dev
```

### 3. Build

```bash
# Frontend
cd frontend && npm run build

# Backend
cd backend && npm run build && npm start
```
