# Go live

One rented server runs the whole site: the pages, the tools that need our server, and HTTPS. It sets itself up from one text that you paste while ordering it. You don't need to log in to it.

## What you need first

| | |
|---|---|
| **An address** | A domain name of your own, such as `example.com`. Check that nobody uses the name as a brand for software. The site's name is one line in `frontend/lib/site.ts` |
| **A server** | Ubuntu 24.04, at least 8 GB of memory and 80 GB of disk, with an Intel or AMD processor. The host must have a "user data" or "cloud config" box when you order. Hetzner Cloud and DigitalOcean have one |
| **A contact address** | An email address that visitors may see. The site doesn't show one yet |
| **A privacy policy and terms** | Read by a lawyer. Our own checklist asks for the policy before strangers upload files. The Privacy page says so too, so that note must be replaced |

## Set it up

1. **Prepare the text.** Open [`server-setup.sh`](../server-setup.sh), copy all of it, and change `example.com` in the line `DOMAIN=example.com` to your address, without `www` or `https://`.
2. **Order the server** with Ubuntu 24.04. Paste the text in the "user data" or "cloud config" box.
3. **Close the other doors.** If your host has a firewall, let in only TCP 80, TCP 443 and UDP 443. You can still log in through the console on the host's website.
4. **Point your address at the server,** right after ordering. Where you bought the domain, add two records of type `A`, one for `@` and one for `www`, both with the server's IP address. Remove other `A` and `AAAA` records for those two names.
5. **Wait about 15 minutes,** then open your address. The HTTPS certificate arrives by itself once the records work.

## Check it before you tell anyone

- Open the site on a phone and a computer. Merge two PDFs, compress one, and turn a scan into Word.
- In the console on the host's website, run this. It must print nothing. If it prints a warning, the server can't keep visitors' files apart, so don't open the site there.

```bash
cd /srv/site && docker compose logs api | grep "hostile file"
```

## Afterwards

**Security updates** happen by themselves once a month: the server builds the same version again with the latest fixes, and restarts. A file that's being worked on at that moment is lost, and the visitor has to start again.

**A new version of the site** goes live only when you run this in the console:

```bash
cd /srv/site && git pull && docker compose up -d --build
```

**Stop uploads at once,** if something is wrong. The tools that work in the browser go on:

```bash
cd /srv/site && docker compose stop api
```

**If the site doesn't open,** this shows how far the setup came:

```bash
tail -n 30 /var/log/cloud-init-output.log
```

**Nothing needs a backup.** The server keeps no accounts, and no files for longer than 30 minutes after a visitor leaves. If it breaks, order a new one with the same text.
