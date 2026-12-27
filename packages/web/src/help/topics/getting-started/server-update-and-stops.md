---
title: Updating the server and finding why it stopped
summary: How an administrator updates (upgrades) the SkillForge server to a new version, goes back if it fails, and reads the log when the server stopped or crashed.
section: operations
learn:
  - How to update a server that runs in Docker, from the archive or from the Windows installer
  - How to check the new version and go back to the old one
  - How to find out why the server stopped
related: getting-started/self-hosting, pages/admin-backups, getting-started/cli
---

The data stays in the data directory, so an update replaces only the program. Database migrations run when the new version starts. They are not undone by starting the old version again, so take a backup before every update.

## Update the server

1. Read the release notes of the new version and create a backup on the Backups page. Keep a copy outside the server.
2. Replace the program. With Docker, start a container of the new version on the same volume; add the environment variables you use:

```bash
docker pull ghcr.io/marin-ai-tech/skillforge:<version>
docker stop skillforge && docker rm skillforge
docker run -d --name skillforge -p 8787:8787 -v skillforge-data:/data ghcr.io/marin-ai-tech/skillforge:<version>
```

   With the archive, stop the server, unpack the new archive into a new folder and start it with the same data directory and `skillforge.env`. With the Windows installer, run the new `skillforge-setup-<version>.exe`: it keeps the data and settings.
3. Check `GET /api/v1/health`: it shows the new version and `db: "ok"`. Then sign in and open an artifact.

People update the command line separately: `skillforge doctor` compares it with the server.

## Go back to the old version

Stop the new version, restore the backup you took before the update into an empty data directory, and start the old version with that directory. What was published after the backup is lost. The steps of a restore are in [Self-hosting, upgrades and backups](getting-started/self-hosting).

## Why the server stopped

Read the end of `logs/skillforge.log` in the data directory:

- `server_stopping` — someone asked it to stop: Ctrl+C, `docker stop`, a closed console window. The record names the signal.
- `server_crashed` — an unhandled error, or a failed start such as a busy port. The record holds the error.
- `server_exit` — the last record of every normal exit, with the exit code.
- No `server_exit` at the end — the process was killed from outside: `kill -9`, Task Manager, no memory left, a power cut. Look in the log of the system or of Docker.
- `background_task_failed` — a background task failed, and the server kept running.
