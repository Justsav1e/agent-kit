# Repository engineering — single-agent workflow

Читать для крупных features/репозиториев, Git/PR,
CI/CD, релизов и изменений эксплуатационного поведения. Не для typo/CSS literal.
Это дополнение к `engineering-workflow`, не вторая система оркестрации.

## Маршрут и полномочия

Задача → точный source → acceptance → небольшая реализация → проверка →
отдельный diff-review → применимая product QA → handoff. Глубина — по риску.
Один основной агент кодит inline. Для high-risk нужен независимый reviewer
или человек; без него явно «проверено самим исполнителем», не independent approval.
Пишет код один агент; другие модели - только read-only второе мнение по
запросу, не обязательный этап и не повод копировать transcript.

Исполнение задачи не разрешает push, merge, release, prod deploy, выдачу прав,
удаление файлов/данных или новую оплату. Даже `--auto` не меняет эти границы.
Найденный лишний вес сначала описать с путём, размером, потребителем и способом
восстановления; не удалять, не обнулять и не выполнять prune/clean автоматически.

## Начало нетривиальной работы

- Проверить действительный Git-корень, branch, status, staged/unstaged/untracked;
  чужой dirty diff не присваивать. Рабочая папка сама не Git-репозиторий.
- Прочитать ближайшие AGENTS и существующий contributor contract. Найти
  lockfile/package manager, точные scripts, CI и аналогичную feature.
- Для monorepo определить affected packages **и их зависимые пакеты**, shared
  configs, lockfile и codegen. Не устанавливать Nx/Turbo только из-за monorepo.
- Составить короткий task packet: outcome, acceptance, invariant, non-goals,
  affected surface, риск, доказательство готовности. Файл нужен только если
  переживёт сессию; не плодить PLAN/REPORT на каждую правку.
- Выбрать один skill текущей фазы через `find-skills QUERY`.
  Прочитать выбранный SKILL.md целиком и только нужные reference-файлы.
  Второй аналогичный skill подключать ради конкретного пробела, не «на всякий».

## Автотесты и product gate

Автотесты разрешены. Цель — ловить конкретную поломку, не достичь выдуманного
процента покрытия. Сначала назвать failure/invariant, потом выбрать проверку.
Для bugfix воспроизвести баг и показать red → fix → green, когда выполнимо.
Если воспроизведения нет, не выдавать гипотезу за root cause.

| Изменение | Минимальное полезное доказательство |
|---|---|
| Статический текст/локальный стиль | diff + применимая дешёвая проверка; render для видимого изменения |
| Логика/bugfix | targeted regression; реальные branches/side effects, не наличие mock |
| API/бот/интеграция | контракт, failure/timeout, auth/idempotency/retry где применимо; интеграционный тест |
| UI flow | пользовательский сценарий + loading/empty/error, keyboard/focus, viewport |
| Геометрия/анимация | реальные промежуточные состояния/scroll/resize, cleanup, reduced-motion и performance baseline |
| Auth/payments/concurrency/schema | инварианты + negative/race/compatibility cases, broad relevant checks, recovery и независимый review |

Лестница: syntax/static → targeted tests → affected integration/packages →
build/typecheck → runtime/product QA → broader suite при cross-cutting/high-risk.
Нельзя выдавать отсутствие runner/тестов за зелёный test job. Сначала добавить
реальный минимальный тест либо честно обозначить gap. Не ослаблять assert или
security check ради прохождения. Flaky check имеет owner, причину и срок исправления;
retry скрытого бага не превращает результат в безусловный pass.

Playwright: тестировать видимое пользователю поведение; устойчивые role/label
locators, изолированные данные/context, web-first assertions, без arbitrary sleeps.
Не зависеть от живого чужого API в каждом PR. Trace на первом retry/failure,
не постоянная запись всего. Baseline screenshots привязать к окружению,
viewport, fonts и данным; обновлять после просмотра, не автоматически после diff.
Для композиции нужны просмотр изображения и сравнение с референсом; DOM-тест
не доказывает красоту. Для motion нужны события и состояния, не только screenshot.
[Playwright best practices](https://playwright.dev/docs/best-practices).

Интерактивный браузер (браузер с превью) не заменяет Test/scripts.
Существенная доводка идёт через `frontend-polish` перед bounded `visual-qa`.
Visual diff - Playwright `toHaveScreenshot`/pixelmatch внутри проекта; artifacts
сохранять в ignored project location.

## Git и review

Соблюдать существующие branch/commit/merge rules проекта. Не навязывать squash,
rebase-only, подписи, Conventional Commits или release bot из skill по умолчанию.
Не делать `git add .`, auto-stash, reset, force-push, rebase чужой ветки без
разбора ownership/разрешения. Не публиковать секреты через remote URLs или diff.

PR-пакет: цель, observable acceptance, bounded diff, проверки с результатом,
known gaps, screenshots для UI, compatibility/rollback когда значимы. Findings:
путь/строка, воспроизводимый сценарий, влияние, рекомендация; не вкусовой rewrite.
Self-review — отдельный проход по **всему своему** diff, включая untracked files.
Review только на текущем head; после правок перепроверить затронутые проверки.

## CI: честный merge signal

CI не обязан деплоить. Дешёвые проверки запускаются рано; независимые jobs можно
параллелить. Runner/toolchain/package-manager versions и lockfile фиксируются.
Actions pin — полный commit SHA, **не** Docker `sha256:`. Одна проверенная сборка
даёт immutable artifact/digest для последующего CD.

Для monorepo affected-path detection работает **внутри всегда запускаемого
required workflow**. Required aggregate job с `always()` проверяет `needs`:
failure/cancelled блокируют; skipped допустим только для доказанно unaffected
пакета. Ошибка вычисления affected set не даёт зелёный результат. Проверить
docs-only PR, shared config/lockfile change, failed upstream job, fork PR и
`merge_group`, если используется merge queue. Не ставить workflow-level `paths`
на required check: он может навсегда остаться Pending.
[GitHub required checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).

Caches не являются источником истины: ключ включает runtime/platform/lockfile
и все relevant inputs; cold run должен работать. Untrusted PR cache/artifact
не передавать в privileged deploy. Сборка успешна ≠ тесты были выполнены.

## CI/CD security и выпуск

`GITHUB_TOKEN`: минимум прав, запись только в нужном job. Не выполнять код
fork PR в privileged `pull_request_target`/`workflow_run`. Не вставлять PR title,
branch или другие untrusted strings прямо в shell; передавать как данные через
env/аргументы. OIDC с ограниченной trust policy где поддерживается; deploy
secrets только в защищённом environment. Не публиковать сырые traces с токенами.
[GitHub secure use](https://docs.github.com/en/actions/reference/security/secure-use).

Публикация artifact и production deploy — разные действия. Promotion по digest,
environment approval, проверка актуального approved commit, защита от гонки
deploys, health/smoke после выкладки, предыдущий digest для rollback. Не считать
`curl` webhook с 200 доказательством, что нужная версия работает. Автодеплой
на каждый main push — только отдельное решение владельца, не шаблон по умолчанию.
Coolify не пересобирает «тот же» исходник при модели build-once/promote-many.
Его ресурс должен указывать на **именно выпущенный** digest, не старый SHA tag.
Механизм обновления ресурса и deploy должен проверяться по live API и approval.
[Coolify CI/CD](https://coolify.io/docs/applications/sources/github/actions).

Контейнеры: minimal multi-stage runtime, `.dockerignore`, non-root, секреты через
secret mounts/runtime store — не ARG/ENV в image; скан именно shipped artifact.
Детали production gate: `security.md`; порядок выпуска — `deploy.md`.
Наличие этих правил не означает, что pipeline выбранного проекта реализован
или одобрен для production.
[Docker multi-stage](https://docs.docker.com/build/building/multi-stage/).

Schema: expand/contract когда нужно, old/new app compatibility, миграции отдельно
от старта каждой replica; backup + проверенное восстановление до опасных операций.
Rollback кода не гарантирует rollback данных. Не обещать обратимость SQL автоматически.
Наблюдаемость: health/readiness, structured redacted logs, correlation IDs,
ошибки/латентность/ключевой business flow; actionable alerts с владельцем/runbook.
Не устанавливать весь observability stack без эксплуатационного требования.

## Минимальный repository operating contract

Для большого/клиентского проекта обновить **существующие** docs. Только если
эквивалента нет: короткий CONTRIBUTING + раздел operations в README или один
`docs/operations.md`. Не создавать весь набор пустых документов.

Зафиксировать:

- Git root/default branch, package/dependency boundaries, owners, merge/review policy.
- Reproducible setup и точные dev/test/build/codegen команды; версии и lockfile.
- CI triggers, affected strategy, required/advisory checks, расположение workflow.
- Artifact registry/digest, deploy target, approvals, health, rollback/DB recovery.
- Env **names**, секретное хранилище и права — никогда значения; локальные fixtures.
- Где logs/metrics/errors, кто реагирует; ограничения и ещё не проверенные пункты.
- Что generated и чем воспроизводится; что tracked, ignored, private и сколько хранится.

Source/tests/workflow config — в repo. Skills общего пользователя — вне repo.
Temporary screenshots, traces, coverage и caches — в существующем ignored
artifact directory либо private directory вне проекта; CI artifacts с явной
retention. Утверждённые design refs/ADRs — durable docs. Не переносить task
transcript в README/память агента; память — только по просьбе пользователя.

Финал: acceptance → actual evidence → not verified → risks. Никакого «готово»
по одному зелёному build или ощущению модели. Новая инфраструктура оправдана
только когда сокращает ошибки/обслуживание, а не когда красиво выглядит в схеме.
