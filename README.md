# Anna Strok: dance classes platform

[annastrok.com](https://annastrok.com)

![Anna Strok, Frame Up Strip choreographer](public/images/og/home.jpg)

Website, online store and back office for choreographer Anna Strok, based in Warsaw. It
presents offline and online classes in three languages, sells courses and memberships,
opens access to the lessons in Telegram and keeps the daily work in one place.

## What it does

**For students**

- Landing pages for every class and course in English, Polish and Russian
- Checkout in PLN and EUR with cards, wallets and local payment methods
- Automatic access to private Telegram groups and channels after payment
- A personal page with current access and renewals
- Sign-up forms for offline groups

**For the team**

- Sales, course groups and promo periods managed without a developer
- Student base with purchases, sign-ups and access in one card
- Personal invitations, email broadcasts and reminders
- Invoices and monthly sales reports

## Tech stack

| Area         | Tools                                                    |
| ------------ | -------------------------------------------------------- |
| Application  | Next.js (App Router), React, TypeScript                  |
| UI           | styled-components, Radix UI, Swiper, MobX                |
| Localisation | next-intl                                                |
| Data         | PostgreSQL, Drizzle ORM                                  |
| Integrations | Stripe, Telegram Bot API, Resend, Mixpanel               |
| Documents    | React PDF                                                |
| Quality      | Node.js test runner, Playwright, ESLint, Prettier, Husky |
| Delivery     | GitHub Actions, Vercel                                   |

## How it is built

- **One application.** Pages, API routes, scheduled jobs and the back office live in a
  single Next.js project and share one typed domain layer.
- **Reliable payments.** Stripe events are stored first and processed as repeatable
  background jobs, so a repeated event does not
  charge or grant access twice.
- **Versioned database.** The schema is described in TypeScript, and every change ships
  as a reviewed migration.
- **Tested at three levels.** Unit tests, integration tests against a real PostgreSQL
  and browser tests on each deployment run in CI.

## Project structure

```text
src/
├── app/          Pages, API routes and the back office
├── components/   Shared UI components
├── db/           Schema, queries and database tools
├── lib/          Domain logic and integrations
├── messages/     Texts in English, Polish and Russian
├── stores/       Client state
└── styles/       Theme and global styles
drizzle/          Database migrations
tests/            Unit, integration and end-to-end tests
```

## Local development

Requires Node.js 24.18 (see `.nvmrc`) and npm.

```bash
nvm use
npm install
npm run dev
```

The site opens at [localhost:3000](http://localhost:3000). Payments, email, Telegram and
the database need their own environment variables, which are not part of the repository.

| Command             | Purpose                                 |
| ------------------- | --------------------------------------- |
| `npm run check`     | Formatting and lint                     |
| `npm run typecheck` | TypeScript                              |
| `npm test`          | Unit tests                              |
| `npm run verify`    | Everything above and a production build |
