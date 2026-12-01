# Security gate: сайты и production

Этот workflow обязателен для любого проекта, который агент собирается отдавать
в production. Он дополняет `workflows/sites.md` и `workflows/deploy.md`.

Правило простое: если пункт неизвестен, он не считается выполненным. Агент
останавливает production-деплой, сообщает, какой пункт не закрыт, и запрашивает
решение владельца проекта. Исключения фиксируются в проектной документации с
владельцем и сроком пересмотра.

## Архитектура: STATIC-FIRST

- Если проект можно отдать готовыми HTML/CSS/JS-файлами, не вводить постоянный
  Node.js-сервер.
- Для лендингов, каталогов, корпоративных сайтов и портфолио по умолчанию
  рассматривать Astro в static-режиме или другой static-first генератор.
- Динамическую форму, webhook или другой небольшой API выносить в минимальный
  отдельный endpoint с собственной валидацией, лимитами и логированием.
- Next.js использовать только если есть конкретная необходимость в SSR, RSC,
  Server Actions или другой серверной возможности Next. В плане проекта должно
  быть явно написано, какую задачу это решает.
- Не тащить серверный runtime, базу данных или дополнительные сервисы «на
  будущее».

## Зависимости и supply chain

- Выбирать поддерживаемые версии framework/runtime и не оставлять критические
  обновления без причины. Major-обновления не игнорировать годами: прогонять их
  через тесты и планировать отдельно.
- Всегда коммитить lockfile (`pnpm-lock.yaml`, `package-lock.json` или
  эквивалент) и собирать/деплоить именно по нему.
- Не использовать `*` и `latest` в `package.json`. Framework/runtime и другие
  security-critical зависимости фиксировать точными версиями; диапазоны для
  второстепенных пакетов допустимы только вместе с lockfile и регулярным
  аудитом.
- Перед каждым production-деплоем запускать `pnpm audit --prod` или
  `npm audit --omit=dev`; критические уязвимости должны быть закрыты либо иметь
  явно утверждённое исключение.
- Проверять устаревшие критичные пакеты (`pnpm outdated`/`npm outdated`) и
  регулярно обновлять их. Renovate или Dependabot должны автоматически создавать
  PR для security/minor/patch updates.
- Минимизировать зависимости: пакет ради нескольких строк кода сначала сравнить
  с реализацией на стандартной библиотеке. Любая новая зависимость должна иметь
  конкретную пользу и проверяемый владелец.
- Не обходить аудит флагами `--force`, не коммитить сгенерированные секреты и не
  принимать неизвестные postinstall-скрипты без проверки.

## Контейнер и runtime

- Production image собирать отдельным final stage из build image. В final stage
  не должно быть `devDependencies`, компиляторов, package manager-кэшей и
  диагностических инструментов (`curl`, `wget` и т. п.), если они не нужны для
  запуска.
- Финальный контейнер запускать от отдельного non-root пользователя. Явный
  `USER <name>` обязателен; отсутствие `USER` считается запуском от root и
  блокирует деплой.
- Использовать `read_only` filesystem, где это совместимо с приложением; для
  необходимой временной записи явно выделять `/tmp` или отдельный writable
  volume.
- Сбрасывать capabilities (`drop: [ALL]`) и возвращать только конкретно
  необходимые. Не использовать `privileged`, host network/PID/IPC, host
  devices или Docker socket (`/var/run/docker.sock`).
- Секреты передавать только во время запуска через Coolify env/secrets. Не
  запекать их в image, Dockerfile, Git, логи, тестовые fixtures или документацию.
- Регулярно пересобирать образы из свежих поддерживаемых base images. Для важных
  production-образов по возможности фиксировать base image digest.
- Задавать ненулевые CPU/RAM limits и проверять их на фактически запущенном
  контейнере, а не только в compose-файле.

## Coolify

- Для production-приложения выбирать Build Pack `Dockerfile`, если в репозитории
  есть проверенный Dockerfile. Не переключаться на Railpack/Nixpacks молча:
  выбранный build pack и итоговый образ проверяются после деплоя.
- После сборки проверить фактический контейнер через `docker inspect`: non-root
  `Config.User`, ожидаемые `Cmd`, ненулевые limits, отсутствие mounts/socket и
  подозрительных процессов/файлов.
- Публичные порты открывать только по необходимости. Панель Coolify и служебные
  realtime-порты держать закрытыми внешним firewall, если они не нужны извне.
- Включать access-логи reverse proxy с ротацией и заранее знать, где их читать
  при инциденте.

## Обязательная проверка перед завершением

Агент выводит этот блок в итоговом сообщении и подставляет реальные результаты:

```text
Production security check:
✓ framework/runtime version supported: <version + source>
✓ no known critical vulnerabilities: <audit command + result>
✓ lockfile present and used: <path>
✓ container runs non-root: <Config.User / UID>
✓ read-only filesystem or documented writable paths: <result>
✓ capabilities dropped: <result>
✓ no privileged mode: <result>
✓ no host namespaces/devices/docker.sock: <result>
✓ secrets outside image and repository: <result>
✓ production image excludes devDependencies/tools: <result>
✓ CPU/RAM limits non-zero: <result>
✓ unnecessary public ports closed: <result>
✓ access logs available: <location>
```

Нельзя ставить `✓` по предположению, по содержимому Dockerfile или по настройке
Coolify до фактической проверки. Если пункт не применим, написать причину;
если проверить его нельзя — production-деплой не объявлять завершённым.
