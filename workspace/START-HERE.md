# START HERE

Маршрутизатор рабочей папки: отвечает на вопрос «куда идти». Детали процесса -
в `workflows/` и в `AGENTS.md` проектов.

## Обязательная проверка безопасности

Перед любым production-деплоем открыть [`workflows/security.md`](workflows/security.md).
Неизвестный пункт не считается пройденным. Push - не разрешение на выкладку.

## Маршрутизация

Открой только workflow текущей задачи. Для смешанной задачи единица работы -
проект целиком, а не отдельный слой.

| Задача | Workflow | Проекты в |
|---|---|---|
| Сайт, лендинг, портфолио, любой UI | [`workflows/sites.md`](workflows/sites.md) | `sites/` |
| Новый сайт: критерии готовности | [`workflows/acceptance-criteria.md`](workflows/acceptance-criteria.md) + `sites/_registry.md` | `sites/` |
| Правки и доводка при принятом дизайне | [`workflows/frontend-revisions.md`](workflows/frontend-revisions.md) | выбранный проект |
| Требования РФ к сайту: документы, cookie, согласия, реклама, продажи | [`workflows/sites-ru-compliance.md`](workflows/sites-ru-compliance.md) | выбранный проект |
| Юридические документы: договоры, оферты, политики, согласия | [`workflows/legal-documents.md`](workflows/legal-documents.md) | выбранный проект |
| Бот, парсер, форма, API, отдельный backend | [`workflows/backend.md`](workflows/backend.md) | `backend/` |
| Поиск, чтение страниц, сбор данных, документация библиотек | [`workflows/scraping.md`](workflows/scraping.md) | `docs/research/` проекта |
| Деплой, домен, SSL, Docker, Coolify | [`workflows/deploy.md`](workflows/deploy.md) | проект задачи |
| Безопасность и подготовка к production | [`workflows/security.md`](workflows/security.md) | проект задачи |
| Большой репозиторий, PR, тесты, CI/CD | [`workflows/repository-engineering.md`](workflows/repository-engineering.md) | Git-корень проекта |
| GitHub-доступ, security-сканы, независимое ревью | [`workflows/github-security.md`](workflows/github-security.md) | выбранный репозиторий |
| Безопасность самого агента: чужие репозитории и скиллы, права, секреты | [`workflows/agent-safety.md`](workflows/agent-safety.md) | среда агента |
| Найти подходящий скилл | скилл `find-skills` | - |

## Новый проект

1. Папка в `sites/` или `backend/`, внутри - копия [`templates/project/`](templates/project/):
   `AGENTS.md` проекта, `docs/decisions.md`, `docs/plans/backlog.md`, `docs/design.md`.
2. Проект с кодом сразу получает приватный Git-репозиторий
   ([github-security](workflows/github-security.md)). Чистая документация - нет.
3. Записать проект в таблицу ниже.

## Проекты

| Проект | Путь | Что это | Репозиторий |
|---|---|---|---|
| <!-- пример --> | `sites/example` | лендинг кофейни | приватный |

## Где что хранится

- Решения проекта - `docs/decisions.md` (что решили, когда и почему; кто решил).
- Планы и отложенное - `docs/plans/backlog.md`.
- Дизайн - `docs/design.md`, сложные взаимодействия - `docs/interaction.md`,
  критерии приёмки - `docs/acceptance.md`, исследования - `docs/research/`.
- Грабли и повторяющиеся сбои - `docs/guardrails.md`.

Память агента между сессиями - эти файлы, а не память модели. Историю проектов
и подробные инструкции в этот файл не добавлять.

## Скиллы и проверки

Риск и глубина реализации - скилл `engineering-workflow`. Творческая глубина
фронтенда - `web-director`. Существенный фронтенд: реализация → `frontend-polish`
→ финальный `visual-qa` → проверка человеком. Проверки - `AGENTS.md`, п. 8, и
[`repository-engineering`](workflows/repository-engineering.md).
