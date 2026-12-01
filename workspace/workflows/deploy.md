# Деплой: GitHub → registry → Coolify

Это процесс, а не универсальный YAML для копирования.
Перед production нужны `security.md` и актуальный operating contract проекта
из `repository-engineering.md`. Деплой/изменение сервера требуют разрешения пользователя.
Подключение GitHub App, выдача токенов и включение auto-deploy не происходят сами.

## Выбрать путь

- Preview/стенд: Coolify может собирать из approved repository/branch.
  Проверить build pack, base directory, lockfile, port и ресурсы по факту.
- Клиентский production: CI проверяет и собирает один immutable artifact,
  registry хранит digest, Coolify запускает **этот digest** после approval.
  Нельзя пересобирать в CD другой artifact из «того же» исходника.

Static-first для сайта, если задача не требует server runtime. Dockerfile
предпочтителен когда нужен воспроизводимый контролируемый образ; не менять
существующий рабочий build pack без доказанной причины. Не брать старые
версии Node/actions/ports из исторического примера — сверить с проектом.

## Контракт CI → CD

1. CI: реальные tests/static/build для affected surface. PR, в том числе fork,
   не получает production credentials. Нет placeholder green checks.
2. Publish: approved commit, отдельные минимальные registry permissions;
   artifact metadata содержит source SHA и digest. Проверить architecture.
3. Approve: человек подтверждает release/target; environment protection и
   отдельные narrowly-scoped deploy credentials. Push сам по себе не approval.
4. Promote: обновить resource на конкретный digest проверенным live API/UI,
   затем вызвать deploy. Webhook сам по себе **не обновляет старый SHA tag**.
5. Verify: дождаться результата, проверить actual image digest, health,
   critical flow, domain/redirect/TLS и relevant telemetry. HTTP 200 от webhook
   означает принятие запроса, а не успешную выкладку.
6. Rollback: сохранить предыдущий digest и config revision; проверить
   совместимость состояния/БД. Не обещать «откат за минуту» без испытания.

Для GitHub Actions: full commit SHA у actions, `permissions` минимум, secrets
только через безопасные inputs/env, не подстановка их в текст shell script.
Изолировать build от privileged deploy; concurrency policy не должна допустить
выкладку устаревшего релиза поверх нового. Человеческий approval не отменяется
`--auto` агентского shell. У auto-deploy должен быть отдельный approved scope.

## Образ и конфигурация

- Multi-stage, минимальный runtime, non-root; не отправлять `.git`, локальные
  caches, node_modules, `.env` и тестовые записи в build context.
- Build secrets — secret mounts, не ARG/ENV/layers. Runtime secrets — серверное
  хранилище. Public client configuration действительно публичная.
- `NEXT_PUBLIC_*` у Next.js фиксируются при build: production значения требуют
  правильной стратегии artifact promotion, а не замены env после сборки.
  Либо единый public config, либо explicit environment-specific build — это
  осознанное исключение из promotion одного artifact, не секрет в JS.
- Для Next standalone проверить output, runtime assets, bind address и port;
  для static — отдельный web server. Не тащить Next runtime ради статики.
- Health/readiness, ненулевые resource limits, volume/data ownership и backup.
  Недоступность базы после миграции не чинится одним image rollback.

## Сервер и эксплуатация

Настройка VPS/firewall/Docker/Coolify — отдельная задача с scope и rollback.
Не выполнять удалённый install script через pipe-to-shell из документации.
Проверять источник/release, скачанный код и доступ к setup UI. Не открывать
admin panel всему интернету. Docker published ports и firewall провайдера
проверять фактически; наличие правила UFW не доказывает изоляцию.
Доступность registry/CDN из региона проверяется измерением, не прошлой заметкой.

Не навязывать одну страну хостинга, аналитику или правовой шаблон всем клиентам.
Персональные данные, cookie/consent и международные продажи требуют отдельной
актуальной проверки требований для бизнеса/региона; местоположение VPS само
по себе не решает compliance. Не собирать ненужные данные и секреты в logs.

Для сайтов российской аудитории перед запуском пройти применимые пункты
[sites-ru-compliance.md](sites-ru-compliance.md) из `docs/acceptance.md` проекта.
Непроверенный сбор данных, трекинг или продажи не включать в production.
Уведомления Роскомнадзору не готовим и не подаём; обязанность владельца сайта
отмечаем при передаче, не требуем квитанцию как результат разработки.

## Небольшой общий сервер (Coolify, 2-4 ГБ)

Если на одном VPS живут несколько проектов, сборка образа прямо на сервере берёт
1-1,5 ГБ на минуту-две и выдавливает работающие сервисы в своп. Поэтому:

- **Production-проекты на сервере не собираются.** CI (например, GitHub Actions)
  проверяет и собирает образ, кладёт его в registry (GHCR), Coolify только
  запускает этот образ (resource «Docker Image»). Сборка в Coolify из репозитория -
  только для preview/стенда и с ведома пользователя.
- **У каждого контейнера ненулевой лимит памяти** - `mem_limit` в compose или
  Coolify → resource → Resource Limits. Ориентир: статика (Caddy/nginx) 64-128M,
  Django/uvicorn 256-384M, Next.js 384-512M, Postgres 256M (не меньше
  shared_buffers + запас). Лимит = реальное потребление × 2-3: после выкладки
  проверить `docker stats --no-stream`. Один проект не должен уронить остальные.
- **Когда расширять сервер или разносить проекты:** available регулярно меньше
  500 МБ, `/proc/pressure/memory` some avg60 выше ~5 %, сборки или OOM-kill.
  Своп сам по себе не сигнал: туда уходят долго спящие процессы.

## Бэкапы баз

У каждой production-базы: расписание дампов, **проверка восстановлением** во
временную базу (бэкап, который не восстанавливали, бэкапом не считается) и копия
вне этого сервера. Preview/dev-базы можно без бэкапа - это записать явно.
Где лежат копии, как часто и кто получает тревогу - в `docs/deploy.md` проекта.
Персональные данные в копиях - по тем же правилам, что в базе (152-ФЗ для РФ).

## Coolify MCP (если подключён)

- **Без вопроса:** обзор, диагностика приложений и сервера, логи, статусы, чтение
  env с маской, поиск по документации Coolify.
- **С подтверждением пользователя:** deploy, restart/stop/start, изменение env,
  создание и удаление ресурсов, bulk-операции. MCP сам спрашивает перед
  destructive-вызовом - это не заменяет согласие пользователя на саму операцию.
- Правила выше действуют и через MCP: не собирать образы на общем сервере,
  ставить лимиты памяти. Токен MCP - с минимальными правами (read + deploy).

## Артефакты и приёмка

В существующих project docs сохранить digest/commit, target, approvals, фактически
пройденные проверки, известные gaps, rollback/data recovery и владельца alerts.
Без значений токенов и без deployment log dump. Retention образов/backups/logs
согласовать; не включать garbage collection/prune автоматически.

Manual smoke: основной user flow, реальные failure states, необходимые
responsive состояния, актуальная телеметрия и отсутствие доступа к секретам.
Не делать реальную оплату/рассылку/заявку клиенту как smoke без разрешения.
Непроверенные пункты — ограничения, не зелёные галочки.

## Официальные источники

- [Coolify GitHub Actions](https://coolify.io/docs/applications/sources/github/actions)
- [GitHub secure workflows](https://docs.github.com/en/actions/reference/security/secure-use)
- [Docker multi-stage](https://docs.docker.com/build/building/multi-stage/)
- [Coolify firewall](https://coolify.io/docs/knowledge-base/server/firewall)

