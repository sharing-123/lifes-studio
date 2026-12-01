# Installing on a server

The stack contains the application, PostgreSQL and Caddy, which obtains an HTTPS certificate automatically. It was prepared for Ubuntu 24.04 with 8 GB of memory. Peak application memory measured during one analysis was about 1.6 GB.

Create the server, add your SSH public key, and place the trained CAMUS files in `work/models/camus` on your computer. Then run the following from the project folder on Windows.

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\deploy-linode.ps1 -Server SERVER_IPV4
```

The script uploads the project over SSH, installs Docker and a firewall, generates the database password on the server and asks you to choose a web password. The sign in name is `lifes`.

| Option | Effect |
|---|---|
| `-Domain name.example.org` | Uses your own domain instead of the address based on `sslip.io` |
| `-ResetPassword` | Asks for a new web password |
| `-Public` | Serves the site without any password. Repeat the option on every update |

Without `-Public` the password protection returns. A public site can be found and used by anyone, so never accept identifiable recordings.

Run maintenance commands in `/opt/lifes/deploy` on the server.

```bash
docker compose -p lifes-prod -f compose.prod.yaml logs --tail 100
docker compose -p lifes-prod -f compose.prod.yaml exec -T db pg_dump -U lifes lifes > ~/lifes-backup.sql
docker compose -p lifes-prod -f compose.prod.yaml down
```

Adding `-v` to the last command deletes the database.
