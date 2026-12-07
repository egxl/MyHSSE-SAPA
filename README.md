# MyHSSE SAPA

**SAPA (Saling Peduli, Aman!)** — HSSE gamification & safety-compliance PWA module for **MyHSSE Pelindo**.

## Cloudflare Deployments

- **Worker (App + API):** https://myhsse-sapa.havergalcms.workers.dev
- **Pages (Frontend + Worker API Proxy):** https://myhsse-sapa.pages.dev

## Tech Stack

- **Monorepo:** pnpm workspaces + strict TypeScript
- **Frontend (`apps/web`):** React + Vite + `vite-plugin-pwa` (Worker PWA + `/dashboard` K3 view)
- **Backend (`apps/api`):** Hono (`@hono/node-server`)
- **Database:** SQLite + Drizzle ORM (`better-sqlite3`)
- **Shared (`packages/shared`):** Shared TypeScript types, constants, and rule definitions

## Folder Structure

```text
apps/
  web/          # React + Vite PWA (worker app + HSSE K3 dashboard)
  api/          # Hono REST API + Drizzle ORM (SQLite)
packages/
  shared/       # Shared types & rule engine contracts
docs/
  source/       # Original source documents (.docx)
  specs/        # Extracted Markdown specifications
```

## Scripts

```bash
pnpm install
pnpm dev
pnpm build
pnpm typecheck
```
