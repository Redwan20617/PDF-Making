# Go live

There are three ways. Start with the easiest, and move on when you need more.

| | Free, on GitHub Pages | Free, on Cloudflare | On a rented server |
|---|---|---|---|
| Good for | Showing the site and trying it out | A public site | Everything |
| Tools | All 70, in the browser | The same | The same. Word, Excel and PowerPoint to PDF also take old files (DOC, XLS, PPT) and draw charts |
| Uploads | None | None | For Word, Excel and PowerPoint to PDF |
| Cost | Nothing | Nothing | About €9 to €15 a month, and the address |
| Address | `redwan20617.github.io/PDF-Making` | A free one, such as `potro.yourname.workers.dev`, or your own | Your own |

# Free, on GitHub Pages

GitHub builds the site and publishes it after each change to the branch `main` (`.github/workflows/pages.yml`).

1. On GitHub, open the repository's **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.
2. Open the tab **Actions**, choose **Publish the site**, and press **Run workflow**. After a few minutes, the site is at `https://redwan20617.github.io/PDF-Making/`.

**If the run says that `main` isn't allowed to deploy:** open **Settings**, **Environments**, **github-pages**, and add `main` under the deployment branches. Then run it again.

**If the run says `No artifacts named "github-pages" were found`:** GitHub was slow for a moment. Start a new run with **Run workflow**. Running the failed one again doesn't help, because it then finds two uploads.

**Its limits:** GitHub doesn't allow online businesses there, so move to Cloudflare or a server before you sell anything. It also can't send our security headers. The most important one, which stops a page from sending documents anywhere, is in each page too. Without the others, another site could show ours inside its own page.

**Take the site offline:** open **Settings**, then **Pages**, and choose **Unpublish site**.

# Free, on Cloudflare

Cloudflare takes the site from GitHub, builds it and shows it. It does so again after each change to the branch `main`.

1. **Create a free account** at [dash.cloudflare.com](https://dash.cloudflare.com).
2. **Start a project.** Go to **Workers & Pages**, choose **Create application**, then **Import a repository**. Connect your GitHub account, and allow only the repository `PDF-Making`.
3. **Fill in the form.** Names can differ a little, because Cloudflare changes its pages now and then.

| Field | What to put there |
|---|---|
| Project name | `potro`. It must be the same as `name` in [`frontend/wrangler.jsonc`](../frontend/wrangler.jsonc) |
| Production branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Root directory, or path (under advanced settings) | `frontend` |
| Builds for other branches | Off |

4. **Press deploy** and wait a few minutes. Cloudflare then shows the address of your site.
5. **Tell the site its own address.** Search engines need it. In the project, open **Settings**, then **Build**, and add a variable for the build: the name is `NEXT_PUBLIC_SITE_URL`, and the value is the address, such as `https://potro.yourname.workers.dev`, without a slash at the end. Then run the last build again.
6. **Check it** on a phone and a computer: merge two PDFs, and edit one.

**Another name:** change `name` in `frontend/wrangler.jsonc` and `BRAND` in `frontend/lib/site.ts` before step 2.

**An address of your own:** add it later in the project's settings under **Domains**, and change `NEXT_PUBLIC_SITE_URL` too.

**Take the site offline:** delete the project in its settings. The code on GitHub stays.

# On a rented server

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
