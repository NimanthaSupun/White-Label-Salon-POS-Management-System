<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ pnpm install
```

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ pnpm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).

## Local branding setup

From the workspace root, copy `.env.example` to `.env` and
`apps/api/.env.example` to `apps/api/.env` if those files are absent.
Set a local PostgreSQL password and use its URL-encoded form in
`DATABASE_URL`. Verify the URL points to your local development database.

```sh
docker compose up -d --wait postgres
pnpm --dir apps/api exec prisma generate
pnpm --dir apps/api exec prisma migrate deploy
pnpm --dir apps/api exec prisma migrate status
pnpm --dir apps/api exec prisma db execute --file prisma/dev-seed.sql
```

Run the seed only against a development database. It inserts the synthetic
Royal Beauty Salon row if it is missing and preserves existing settings.

Set `API_BASE_URL` in `apps/web/.env.local` using `apps/web/.env.example`
as a reference. Start `pnpm --dir apps/api start:dev` and
`pnpm --dir apps/web dev` in separate terminals, then open
`http://localhost:3000`. The liveness, database readiness, and public branding
routes are under `http://127.0.0.1:4000/api/v1`.

## Optional Redis cache

For local use, start the Compose Redis service and set
`REDIS_URL=redis://127.0.0.1:6379` in `apps/api/.env`.

`GET /api/v1/health/redis` returns `200` with `redis: connected` when Redis
responds and `200` with `redis: disabled` when the URL is unset. A configured
Redis service that cannot respond returns a sanitized `503`. The liveness and
PostgreSQL health routes check their own dependencies.

`RedisService` exposes string reads, writes with a positive TTL in seconds,
and key invalidation. Cache keys are prefixed with `salon:cache:`.
Callers should fall back to PostgreSQL when an optional cache read fails.

When Redis is enabled, the public branding endpoint caches the five public
fields for 60 seconds under `salon:cache:v1:branding`. Missing settings are
read from PostgreSQL on the next request. The endpoint sends
`Cache-Control: no-store` for clients. A future settings update endpoint
should invalidate the branding key after committing its changes.

## Owner setup and sessions

Apply the existing migrations and build the API before creating the first owner.
From the workspace root, enter your chosen password through a masked Bash prompt.
The password must have at least 15 characters.

```sh
pnpm --dir apps/api build
bash -c '
  read -r -s -p "Owner password: " salon_owner_password || exit 1
  printf "\n"
  printf "%s\n" "$salon_owner_password" |
    pnpm --dir apps/api run owner:bootstrap owner@example.com
'
```

Replace `owner@example.com` with the owner's email. Bootstrap creates one owner
and records an audit event. A subsequent bootstrap is rejected if an owner
already exists. Password recovery is a separate workflow.

`APP_ORIGIN` defaults to `http://localhost:3000` for development. Set it to
the exact HTTPS frontend origin in production. When developing across two
ports, use the same host name for the browser and API.

| Endpoint under `/api/v1` | Behavior |
|---|---|
| `POST /auth/login` | Accepts JSON containing `email` and `password` with the configured `Origin`. Sets an HttpOnly cookie and returns the account, expiry, and CSRF token. |
| `GET /auth/me` | Returns the current account and CSRF token for a valid session cookie. |
| `POST /auth/logout` | Requires the cookie, configured `Origin`, and `X-CSRF-Token`. Revokes the session and clears the cookie. |

Sessions expire after eight hours. Login limits are maintained in the API
process and apply by installation, request source, and normalized account.
For deployment, use a restricted PostgreSQL runtime role and an HTTPS reverse
proxy. Apply role capabilities and record-ownership checks as business routes
are added.
