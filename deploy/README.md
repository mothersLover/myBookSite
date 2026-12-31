# Обновление kuzbook.ru

Push в main или ручной запуск Deploy kuzbook.ru для main передаёт серверу SHA коммита. GitHub хранит ключ в секрете KUZBOOK_DEPLOY_KEY. У пользователя kuzbook-ci нет доступа к Docker. В authorized_keys ключ ограничен параметрами restrict и command="/usr/local/bin/kuzbook-ssh-gate". Единственная разрешённая через sudo команда — /usr/local/sbin/kuzbook-trigger без аргументов.

Сервер сверяет SHA с main до и после сборки. Docker Buildx собирает Dockerfile, frontend, src и pom.xml из git archive. Проверки Maven выполняются при сборке. Одновременно работает только одно обновление. При разрыве SSH процесс systemd продолжит работу. Проверяйте результат на сервере.

## Выпуск

1. Проверяются свободное место и доступность текущей версии. Caddy при наличии /data/deploying возвращает 503 для всех методов кроме GET и HEAD.
2. Приложение останавливается на время копирования и смены версии. В том backups записывается safety-архив с pg_dump и содержимым downloads. Проверяются оглавление дампа и CRC файлов ZIP. Копии доступны в разделе «Система». Они хранятся на том же диске до ручного удаления. Следите за местом и скачивайте важные копии отдельно. Расписание ежедневных копий независимо.
3. После старта проверяются главная, карта сайта, RSS и вход локально и через HTTPS. При ошибке запуска или проверки восстанавливаются схема public с данными, файлы и предыдущий образ. Повторная проверка записывается в журнал. Задание при откате отмечается как неудачное.

## Проверка на VPS

```sh
journalctl -u kuzbook-deploy -n 80 --no-pager
cat /var/lib/mybooksite-deploy/current
cd /opt/mybooksite
docker compose ps
docker inspect mybooksite-app-1 --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
```

Рабочая копия Git на VPS остаётся на исходной версии. Для перезапуска используйте docker compose up -d --no-build. Изменения compose.yaml, Caddyfile, .env и самих сценариев устанавливаются отдельно после проверки. Пути установки deploy.py, ssh-gate и trigger соответственно /usr/local/lib/kuzbook/deploy.py (0700), /usr/local/bin/kuzbook-ssh-gate (0755) и /usr/local/sbin/kuzbook-trigger (0700). Владелец root.

При отключении VPS или сбое самого восстановления проверьте журнал, тома и маркер /data/deploying в контейнере web. Перед возобновлением записи убедитесь, что приложение, база и файлы соответствуют одной версии. При необходимости используйте предыдущий образ mybooksite-app:previous и сохранённый ZIP той же версии схемы. Автоматический откат не отслеживает ошибки, возникшие после завершения проверок.

## Тест отката

check_rollback.py изменяет тестовую базу и файлы. Запускайте только в /opt/kuzbook-check с отдельным Compose-проектом kuzbookcheck, пустой базой, портом 18086, томом kuzbookcheck_caddy_data и образом kuzbookcheck-broken:latest с командой sleep 300. Тест проверяет возврат образа, схемы, строки книги, содержимого и состава файлов, снятие блокировки и ответы сайта.
