---
id: taskflow
type: context
scope: project
visibility: private
schema_version: 1
updated_at: "2026-12-01"
---

# Project Context — TaskFlow

## Overview

TaskFlow is a web-based task management application designed
to help teams organize tasks, track progress, and collaborate
efficiently.

## Project Goals

- Simplify task and project management.
- Provide real-time progress tracking.
- Reduce repetitive administrative work.
- Improve team collaboration.

## Tech Stack

- Frontend: Next.js, TypeScript, Tailwind CSS
- Backend: NestJS
- Database: PostgreSQL
- ORM: Prisma
- Authentication: JWT
- Infrastructure: Docker
- Package Manager: pnpm

## Project Structure

```text
taskflow/
├── frontend/
├── backend/
├── docs/
├── docker-compose.yml
├── context.md
└── README.md
```

## Core Features

- User authentication and authorization
- Workspace management
- Task creation and assignment
- Kanban board
- Performance dashboard
- Email notifications
- Activity logs

## Business Rules

- Each task must belong to a workspace.
- Only administrators can delete workspaces.
- Tasks can have multiple assignees.
- Completed tasks cannot be modified by regular members.
- All timestamps are stored in UTC.

## Coding Guidelines

- Follow SOLID principles.
- Avoid unnecessary abstractions.
- Use meaningful variable and function names.
- Prefer reusable components.
- Handle errors explicitly.
- Avoid using the TypeScript `any` type.
- Write tests for critical business logic.

## Current Development Status

- [x] Project initialization
- [x] Database schema
- [x] Authentication
- [x] Task CRUD
- [ ] Kanban board
- [ ] Notification system
- [ ] Performance dashboard
- [ ] Production deployment

## Known Issues

- Dashboard queries are slow with large datasets.
- Email notifications may be duplicated.
- Mobile layout requires improvement.

## AI Agent Instructions

- Understand existing code before making changes.
- Preserve existing functionality.
- Do not modify unrelated files.
- Do not introduce new dependencies without justification.
- Never hardcode credentials or API keys.
- Ask for clarification when business requirements are ambiguous.
- Run relevant tests after implementing changes.
- Explain significant architectural decisions.

## Development Commands

```bash
pnpm install
pnpm dev
pnpm test
pnpm lint
pnpm build
```

## Current Priorities

1. Optimize database queries.
2. Complete the Kanban board.
3. Implement notification retry mechanisms.
4. Prepare the application for production.

## Last Updated

2026-12-01
