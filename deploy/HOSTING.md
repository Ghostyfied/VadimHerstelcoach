# Hosting Herstelcoach

This guide takes you from renting a server to a running Herstelcoach on your
own web address, and through the work that comes after: daily backups,
restoring one, helping the owner back in, and installing a new version. You do
not need to be a programmer. Follow the sections in order the first time.

**How to read this guide.**

- Every command is in a grey block of its own. Copy the whole block, paste it
  into the terminal, and press Enter. The text before each block says what the
  command does; the text after it says what you should see.
- Text in capitals between angle brackets, such as `<YOUR-DOMAIN>`, is a
  placeholder. Replace it, brackets included, with your own value before you
  run the command. A command with a placeholder left in it does not work.
- Unless a block says "on your own computer", run it on the host, logged in
  over SSH.
- Commands that begin with `sudo` need administrator rights; the host asks for
  your password the first time.
- Every `docker compose` command is run in the folder
  `/opt/herstelcoach/deploy`. Each section that uses one starts by going there
  with `cd /opt/herstelcoach/deploy`. If you opened a new terminal since, run
  that `cd` command again first.
- This guide holds no password, key or real address. The secrets are made on
  the host itself and never written here.

**What you need before you start.**

- An account with a hosting provider inside the EU (section 1).
- A domain name you control, such as one for your practice (section 3).
- An account with an email service inside the EU, with its mail server's
  address, port, user name and password (section 6). You need its password in
  section 2, so choose the service first.
- A password manager, for the three things this guide asks you to keep off the
  host: the backup passphrase, the second-step key and its name.

## 1. Rent a host and install what it needs

**Choose the host.** Rent a virtual server (a "VPS" or "cloud server") with:

- **Ubuntu 24.04** as its operating system;
- its data centre **inside the EU**. Every client's data lives on this server
  and in its backups, so the server, its disks and the place you keep backup
  copies must all be inside the EU;
- **disk encryption**, if the provider offers it: switch it on when you create
  the server;
- at least 2 GB of memory and 40 GB of disk.

**Log in with a key, never a password.** On your own computer, make an SSH key
if you do not have one yet. Press Enter at each question to accept the default,
and choose a passphrase you keep in your password manager:

```sh
ssh-keygen -t ed25519
```

Give the provider the public half of the key when you create the server: the
contents of the file `.ssh/id_ed25519.pub` in your home folder (the file that
ends in `.pub`, never the other one). Then log in from your own computer, with
the user name and address the provider shows:

```sh
ssh <USER-NAME>@<HOST-IP-ADDRESS>
```

If the provider only gives you the user `root`, make a user of your own and log
in as that user from then on. As `root` on the host:

```sh
adduser <YOUR-USER-NAME>
```

```sh
usermod -aG sudo <YOUR-USER-NAME>
```

```sh
rsync --archive --chown=<YOUR-USER-NAME>:<YOUR-USER-NAME> /root/.ssh /home/<YOUR-USER-NAME>
```

Log out, and log in again as `<YOUR-USER-NAME>`. Every command below assumes you
are logged in as your own user, not as `root`.

Now switch off logging in with a password, and logging in as `root` at all, so
the only way in is your own user with your key:

```sh
printf 'PasswordAuthentication no\nPermitRootLogin no\n' | sudo tee /etc/ssh/sshd_config.d/00-herstelcoach.conf
```

Check that both settings are taken. The command prints `passwordauthentication no`
and `permitrootlogin no`:

```sh
sudo sshd -T | grep -i -E '^(passwordauthentication|permitrootlogin)'
```

**If either line says `yes`, stop here** and do not go on to the next command:
another file of your provider's is overruling yours. Ask the provider how their
image sets these two, and change it there.

Apply it:

```sh
sudo systemctl reload ssh
```

Before you log out, open a second terminal on your own computer and log in
again with `ssh` as `<YOUR-USER-NAME>`. If that works, your key works and you
are safe to continue. If it does not, keep the first terminal open and put the
setting back before you close it: remove the file with
`sudo rm /etc/ssh/sshd_config.d/00-herstelcoach.conf` and run the `reload`
command again.

**Automatic security updates.** Install the package that installs Ubuntu's
security updates by itself:

```sh
sudo apt-get update
```

```sh
sudo apt-get install -y unattended-upgrades
```

Switch it on. Answer "Yes" to the question it asks:

```sh
sudo dpkg-reconfigure -plow unattended-upgrades
```

This covers Ubuntu's own packages only. Docker, and the software inside the
app's containers, are updated by hand: section 11 says how, and asks you to do
it once a month even when the app itself has no new version.

**The firewall.** Allow only SSH (port 22) and the web (ports 80 and 443), then
switch the firewall on. Answer `y` when it warns that SSH connections may be
cut; the first command keeps yours open:

```sh
sudo ufw allow OpenSSH
```

```sh
sudo ufw allow 80/tcp
```

```sh
sudo ufw allow 443/tcp
```

```sh
sudo ufw enable
```

Check it. The command lists `OpenSSH`, `80/tcp` and `443/tcp` as `ALLOW`:

```sh
sudo ufw status
```

A port that Docker publishes is reachable from the internet even when the
firewall does not allow it: Docker sets its own rules, past the firewall. That
is why only the proxy, the part that answers on ports 80 and 443, publishes any
port; the database and the server publish none. Do not add a port to any other
service.

**Docker.** Install Docker Engine and its Compose plugin from Docker's own
package repository. These are the steps of Docker's page "Install Docker Engine
on Ubuntu"; if that page has changed, follow the page. First, the tools to add
the repository, and three this guide uses later (`git` to download the app,
`openssl` to make its secrets, `gnupg` to encrypt backup copies):

```sh
sudo apt-get install -y ca-certificates curl git openssl gnupg
```

```sh
sudo install -m 0755 -d /etc/apt/keyrings
```

```sh
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
```

```sh
sudo chmod a+r /etc/apt/keyrings/docker.asc
```

Then the repository itself:

```sh
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
```

```sh
sudo apt-get update
```

And Docker:

```sh
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Let your own user run Docker without `sudo`:

```sh
sudo usermod -aG docker "$USER"
```

Log out and log in again, then check. The command prints a version number:

```sh
docker compose version
```

Being in the `docker` group is the same as being the host's administrator
(`root`): anyone in it can read every file on the host through a container. Add
no one but the host's administrator to it.

**Two checks for the videos.** The server turns every uploaded video into one
that plays on any phone, with the program ffmpeg. The app keeps that program
inside limits: no more memory than you give it (section 2), no swap beyond that
memory, and no copy of its memory left on disk if it crashes (a "core file",
which would hold the uploaded video and the server's secrets). Two settings of
the host itself can undo that. Check both once, now.

First, where the host sends a crashed program's memory. The command prints one
line:

```sh
cat /proc/sys/kernel/core_pattern
```

If the line does **not** begin with `|` — it is `core`, for example — all is
well. If it begins with `|`, the host hands every crash to a program of its
own, which writes the copy outside the app's limit. On Ubuntu that program is
usually the crash reporter `apport` (the line then begins
`|/usr/share/apport/apport`). Switch it off:

```sh
sudo systemctl disable --now apport.service
```

Run the `cat` command again: it should now print `core`. If it still begins
with `|`, set it yourself, for now and after every restart of the host:

```sh
echo 'kernel.core_pattern=core' | sudo tee /etc/sysctl.d/60-herstelcoach-core.conf
```

```sh
sudo sysctl --system
```

Then check once more with the `cat` command.

Second, whether Docker can limit swap. The command prints nothing when it can:

```sh
docker info 2>&1 | grep -i swap
```

If it prints `WARNING: No swap limit support`, the server's memory limit holds,
but the server can still use the host's swap beyond it. See whether the host
has swap at all. The command prints nothing when it has none, and then all is
well:

```sh
swapon --show
```

If it lists a swap file or partition, switch the swap off. The first command
does it now:

```sh
sudo swapoff -a
```

The second keeps it off after a restart: open `/etc/fstab` and put a `#` at the
start of the line with `swap` in it, then save with Ctrl-O and Enter, and close
with Ctrl-X:

```sh
sudo nano /etc/fstab
```

Some hosts make swap another way, from a service of the system, such as swap
in memory ("zram", a device named `/dev/zram0`). This lists every swap the
system manages, one line per unit ending in `.swap`:

```sh
systemctl list-units --type swap --all
```

Switch off each unit whose `ACTIVE` column says `active` — leave the others
alone — with its name in place of `<UNIT-NAME>`, such as `dev-zram0.swap`:

```sh
sudo systemctl mask --now <UNIT-NAME>
```

To undo it later, `sudo systemctl unmask <UNIT-NAME>` and restart the host.

Only if you masked a unit or edited `/etc/fstab`, restart the host, log in
again, and run `swapon --show` once more. It must print nothing:

```sh
sudo reboot
```

**Never copy `local.env` to the host.** The repository holds a file
`deploy/local.env`, for running the app on a developer's own computer. It
switches the app to development settings, which are not safe on a host. The
host uses its own file, made in section 2.

## 2. Generate the secrets and fill in the environment file

**Get the code.** Make the app's folder, give it to your own user, and download
the code into it. `<REPOSITORY-ADDRESS>` is the address you clone the
repository from. For a private repository, git asks you to sign in: use a
deploy key or an access token that can only read, and never write a token into
the address itself — it would stay in the host's command history and in the
downloaded folder:

```sh
sudo mkdir -p /opt/herstelcoach
```

```sh
sudo chown "$USER": /opt/herstelcoach
```

```sh
git clone <REPOSITORY-ADDRESS> /opt/herstelcoach
```

**Generate the secrets.** The app needs six secrets: three database passwords,
two keys, and your email service's password. One script makes them, each as a
file in the folder `/etc/herstelcoach/secrets`, from random values nobody has
seen. It asks for your email service's password and does not show what you
type. Have that password ready (section 6). First make the folder, owned by
`root` and closed to everyone else, so the secrets are never in a folder others
can open:

```sh
sudo install -d -m 0700 -o root -g root /etc/herstelcoach/secrets
```

Then run the script:

```sh
cd /opt/herstelcoach
```

```sh
sudo deploy/scripts/generate-secrets.sh /etc/herstelcoach/secrets
```

Type or paste the mail password without a space before or after it. The app
reads the file with such spaces removed, so the script refuses a password that
is empty or begins or ends with a space or a tab, and writes nothing. When it
is done, it prints one line beginning `wrote` for each of the six files.

The script refuses a folder that already holds secrets. That is on purpose:
the database passwords are stored inside the database when it is first made,
and new ones would no longer match. **Never delete this folder and run the
script again** while the database exists. Nor does changing a database
password's file by hand change the password: the database keeps the one it was
given at its first start, and the app could no longer sign in to it.

The one exception: you have not yet run `docker compose up` (section 4) even
once, so nothing uses the secrets yet. If the script stopped with an error
before it had printed all six `wrote` lines (a full disk, for example), it
refuses to run again while those files are there. Remove them, then run the
script again:

```sh
sudo find /etc/herstelcoach/secrets -mindepth 1 -delete
```

After the first `docker compose up`, never run this command: the database's
passwords and the second-step key could not be made again. To change only the
mail password later, see section 6.

**Give the secrets their owner and rights.** The folder must be owned by `root`
and opened by no one else; each file must be readable by the app's containers
and writable by none. Set exactly that:

```sh
sudo chown root:root /etc/herstelcoach/secrets
```

```sh
sudo chmod 0700 /etc/herstelcoach/secrets
```

```sh
sudo sh -c 'chown root:root /etc/herstelcoach/secrets/*'
```

```sh
sudo sh -c 'chmod 0444 /etc/herstelcoach/secrets/*'
```

Check them:

```sh
sudo ls -la /etc/herstelcoach/secrets
```

You should see the folder (`.`) as `drwx------` owned by `root root`, and six
files, each `-r--r--r--` owned by `root root`: `address_hash_key`,
`app_db_password`, `owner_db_password`, `postgres_password`,
`second_step_key` and `smtp_password`.

**Make the backup folder.** The daily backup (section 7) writes its files into
`/var/backups/herstelcoach`. The container that writes them runs as user number
1000, so that user owns the folder, and nobody else can open it:

```sh
sudo mkdir -p /var/backups/herstelcoach
```

```sh
sudo chown 1000:1000 /var/backups/herstelcoach
```

```sh
sudo chmod 0700 /var/backups/herstelcoach
```

Check it. The line shows `drwx------` and the owner `1000`, or the name of the
host's user with number 1000 (on many hosts that is your own user):

```sh
sudo ls -ld /var/backups/herstelcoach
```

**Fill in the environment file.** The file `deploy/.env` holds the app's
settings: addresses, ports and folder names, never a secret. Start from the
example:

```sh
cd /opt/herstelcoach/deploy
```

```sh
cp production.env.example .env
```

Open it in the text editor `nano`:

```sh
nano .env
```

Each line is `NAME=value`. The example's addresses end in `.invalid`; the app
refuses to start while `PUBLIC_BASE_URL`, `SMTP_HOST` or `MAIL_FROM` still
holds one, and names it. Change all of these:

- `SITE_ADDRESS` — your domain name alone, without `https://` and without a
  slash, for example `app.example.invalid` becomes the name you chose in
  section 3.
- `PUBLIC_BASE_URL` — `https://` followed by the same domain name, without a
  slash at the end. Links in emails are made from it.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER` and `MAIL_FROM` — your
  email service's settings; section 6 says what each is.
- `SECOND_STEP_KEY_ID` — a name for the second-step key: 1 to 64 letters,
  digits, `_` or `-`. The example gives `1`: keep it. Never change it once the
  app is in use (section 8).

One setting is about the host's memory: `SERVER_MEMORY_LIMIT`, the most memory
the server may use, the conversion of uploaded videos included. The example
gives `1g` (one gigabyte), which suits a host with 2 GB: keep it. Converting a
60-second 4K video, the hardest kind a phone films, took the server up to
423 MB, and the server needs memory of its own beside that, so never set it
below `768m`; on a host with memory to spare you may raise it, such as `2g`.
Every `docker compose` command needs this line in `.env`, the nightly backup
too: without it, the command stops and names `SERVER_MEMORY_LIMIT`.

Leave `SECRETS_DIR=/etc/herstelcoach/secrets`,
`BACKUP_DIR_HOST=/var/backups/herstelcoach` and `DB_VOLUME=herstelcoach-db` as
they are, and every other line too. Save with Ctrl-O and Enter, and close with
Ctrl-X.

If a value is missing when you start the app, Docker stops and names the
variable; fill it in and start again.

## 3. Point the domain name at the host

At the company where your domain name is registered, open its DNS settings and
add a record for the name the app will have (the whole domain, or a name under
it such as `app.` followed by your domain):

- type `A`, pointing at the host's IPv4 address;
- and, if the provider gave the host an IPv6 address, type `AAAA`, pointing at
  that address.

A change can take from minutes to a few hours to reach everyone. Check it on
the host. The command prints the host's address beside your domain name; if it
prints nothing, wait and try again:

```sh
getent hosts <YOUR-DOMAIN>
```

Do not start the app before this works. On its first start the proxy asks a
certificate authority for the HTTPS certificate of your domain, and that only
succeeds when the name already points at the host.

## 4. Start the app and check its health

Go to the deploy folder:

```sh
cd /opt/herstelcoach/deploy
```

Build the app and start it. The first time this takes several minutes: it
builds the app, starts the database, brings the database up to date, starts
the server and then the proxy. It returns once every part reports healthy:

```sh
docker compose up -d --build --wait
```

**Check its health.** List the parts and their state:

```sh
docker compose ps
```

You should see `db`, `server` and `proxy` in the column `SERVICE`, each with
`(healthy)` in its status; the column `NAME` shows them as
`herstelcoach-db-1`, `herstelcoach-server-1` and `herstelcoach-proxy-1`. The
`cli` part, which brought the database up to date, has finished and is not
listed.

Ask the app itself, through the internet and over HTTPS:

```sh
curl https://<YOUR-DOMAIN>/api/health
```

It prints `{"database":"reachable"}`. Then open `https://<YOUR-DOMAIN>` in a
browser on your own computer: the sign-in page opens, and the browser shows the
padlock of a secure connection.

**When it does not start.** Read what the server wrote. The command shows its
last 100 lines:

```sh
docker compose logs --tail 100 server
```

If it shows nothing, the step before the server failed, the one that brings
the database's tables up to date. Read what it wrote:

```sh
docker compose logs cli
```

A setting that is wrong is named in a line that begins `Invalid server
settings:`, which names the setting and never its value. Fix it in `.env` and
run `docker compose up -d --build --wait` again. If the server cannot read a
password file, its rights are wrong: run the four commands of "Give the
secrets their owner and rights" in section 2 again.

On the very first start, read the database's log as well:

```sh
docker compose logs db
```

A line that begins `10-roles-and-database.sh:` means the database's first
start failed: a password file is missing, cannot be read, or is blank, and the
line names which. The database then starts again by itself and even reports
`(healthy)`, but without the app's own accounts, and it never makes them on
that volume afterwards. Start over on an empty volume. Stop everything:

```sh
docker compose down
```

Remove the new volume. Do this only if you have not yet done section 5 and the
app has never answered its health check: from then on the volume holds your
practice. First check which volume it is:

```sh
grep '^DB_VOLUME=' .env
```

It prints `DB_VOLUME=herstelcoach-db`. If it prints another name, you are in a
restore (section 9): remove that name, never `herstelcoach-db`, which is then
the old database. Remove the volume by the name the line printed:

```sh
docker volume rm <DB-VOLUME-NAME>
```

Fix what the line named. Usually that is the files' rights: run the four
commands of "Give the secrets their owner and rights" in section 2 again. Then
start again with `docker compose up -d --build --wait`.

**What the logs hold.** Each part keeps its own log, of at most three files of
10 MB. The server writes one line per request: its method, the address within
the app, the status and the time it took. The database writes its errors
without their detail lines, so the value that caused an error is usually not
there; an error's message can still quote what was sent. The proxy records no
requests, but when it cannot reach the server it writes an error line of its
own that holds the visitor's internet address, the address within the app and
the request's headers, with the session cookie's value replaced by `REDACTED`;
every 10 seconds it also writes a line about its own health check. Treat the
database's and the proxy's logs as holding personal data: never paste them
into an email or a ticket.

**What the pages load from other websites.** An exercise in the library can
have a YouTube or Vimeo video. Its page then loads that video's player from
`https://www.youtube-nocookie.com` or `https://player.vimeo.com`, and the
player may show the video full screen, in a small window of its own
(picture-in-picture), and play protected videos. The app's pages load nothing
else from another website: the proxy tells the browser to refuse anything else,
and to let neither the pages nor a player use the camera, the microphone, the
location, payments, USB devices or the browser's advertising topics.

Opening such an exercise contacts YouTube or Vimeo. That site then learns the
visitor's internet address, and the app's own address (your `PUBLIC_BASE_URL`,
without the page within the app), which the browser
sends along because the players refuse to play without it. The player may store
cookies or other data in the visitor's browser: YouTube's privacy-enhanced
address promises no personalised advertising, not no cookies, and Vimeo still
sets cookies when asked not to track. The player also loads parts of itself
from further addresses of YouTube's or Vimeo's own. Whether this needs the
visitor's consent first under Dutch law (Telecommunicatiewet, article 11.7a)
was not established. Decide that before you rely on videos from these sites.

**Run exactly one server.** Never start a second server container, for
example with `--scale`. Everyone who uses the app shares one server's limits:
ten database connections, 10 seconds for each database statement, and four
password checks at a time. Some of the server's safeguards, such as allowing
one password change per account at a time, are kept in that one server's
memory and do not hold across two.

**Uploaded videos, the disk and the memory.** A practitioner can upload a video
of at most 60 seconds to an exercise. The server converts it, which takes from
about 10 seconds to a minute, and keeps only the converted file, usually 5 to
20 MB and at most about 25 MB. The videos are kept in a Docker volume named
`herstelcoach_videos`, on the host's own disk, the same disk as the database
and the backups (section 7).
So the videos, the database and the backups share one disk, and a full disk
stops all three.

To keep room for the database, the server refuses an upload, or the copy of an
exercise with its video, that would leave less than 5 gigabytes free on that
disk. The practitioner is told to try again in a few minutes, and the server's
log holds a line `upload refused for want of disk space`. Nothing frees the
space by itself: when you see that line, or the weekly check (section 7) shows
the disk filling, give the host a larger disk at your provider. To see how
full the disk is (the column `Use%`):

```sh
df -h /
```

An upload also needs memory while it is converted: that is the setting
`SERVER_MEMORY_LIMIT` (section 2). The server converts one video at a time;
others wait their turn, up to five, and a practitioner who uploads while five
are waiting is asked to try again in a few minutes.

**A known gap: a very slow upload.** The server receives two uploads at a
time; a third waits its turn. The proxy ends an upload that stops for more than
a minute, and one sent slower than 1 KB a second once it has fallen a minute
behind that speed: after 60 / (1 − speed / 1024) seconds, the speed in bytes a
second. An upload trickling at 100 bytes a second is ended after about 67
seconds, one at 500 after about 2 minutes; but closer to 1 KB a second it can
last up to the 30 minutes any upload may take, and meanwhile it holds one of
the two places. An honest phone sends far faster. Someone signed in could hold
both places this way and make every other upload wait. The server writes a
line `upload place held long` when an upload has held its place for 10
minutes, with the account that sent it (`accountId`). The weekly check
(section 7) looks for it. A slow phone connection can cause it too, so treat it
as a lead to look into, not proof.

**A known gap of this version.** Nothing in front of the app limits how many
requests one visitor sends to sign-in, to the password reset and to the links
in emails. Someone who floods those addresses can slow the app down or keep
others from signing in, and can crowd out password-reset emails, until the
flood stops. Someone who holds a valid password can pile up stored sign-in
records by signing in over and over, which nothing removes. Guessing a
password stays limited per email address by the app itself.

## 5. Make the practice and its owner

The setup command makes the practice and its owner, the first practitioner,
and emails the owner an invitation. It works only once: when the database
holds no practice yet. The email service must be set up (sections 2 and 6).

Go to the deploy folder:

```sh
cd /opt/herstelcoach/deploy
```

Run the command with your practice's name, your own name, your email address,
your profession, and the language of your account and of the invitation:

```sh
docker compose run --rm -T cli setup --org '<PRACTICE-NAME>' --name '<YOUR-NAME>' --email '<YOUR-EMAIL-ADDRESS>' --role physio --language nl
```

Each value stands between single quotes. If a value itself holds an apostrophe,
as in `Jan's Fysio`, write the apostrophe as `'\''` — `'Jan'\''s Fysio'` — or
the command line is cut in the wrong place.

All five options are needed:

- `--org`: the practice's name.
- `--name`: the owner's name, as the app shows it.
- `--email`: the owner's email address, one plain address.
- `--role`: the owner's profession: `physio`, `strength_trainer` or
  `technique_analyst`.
- `--language`: `nl` for Dutch or `en` for English.

Keep the single quotes around each value. Docker may first print a few lines
about the parts it starts; the command's own lines follow them. When
everything went well, it prints:

```text
Created the organisation and its owner, and sent the owner an invitation email.
```

**What the exit status means.** Right after the command, this shows its exit
status, a number:

```sh
echo $?
```

- `0` — everything was done, the email sent included.
- `1` — refused, failed, or done only in part. The command printed why: a line
  that begins `Nothing changed:` says what was refused; a line that begins
  `Invalid command settings:` names a setting in `.env` that is wrong; a line
  that begins `Failed with` names the kind of error.
- `2` — called wrongly: an option missing, unknown, given twice, or with a
  value it does not take. Nothing was read or changed.

**Status 1 can mean "made, but the email was not sent".** The command then
prints `Created the organisation and its owner; the invitation is stored.` and
a line that begins `Invitation email not sent`. The practice and its owner
exist. Do not run `setup` again: it would refuse, because the practice exists.
Check the email settings (section 6), then run `owner-recovery` (section 10),
which sends a new invitation.

**A usage line that says `pnpm cli`.** A host command called wrongly prints how
to call it, in a line that begins `Usage: pnpm cli setup` or `Usage: pnpm cli
owner-recovery`. Those lines are written for a developer's computer. On the
host, the same command starts with `docker compose run --rm -T cli` where the
line says `pnpm cli`. A word the container does not know, in place of `setup`,
prints the list of commands it does know and exits with status 2:

```text
usage: run.sh migrate | setup <options> | owner-recovery <options> | backup | restore [--without-videos] <file>
```

Of those, `migrate` runs by itself at every start, `backup` is section 7's
and `restore` is run as section 9 says.

**A command that does not finish.** The host commands take turns: a command
that hangs keeps the next one waiting until it is stopped. If one has printed
nothing for several minutes, open a second terminal on the host and list the
running containers:

```sh
docker ps
```

Find the one whose name (last column) contains `cli-run`, such as
`herstelcoach-cli-run-` followed by a code, and stop it:

```sh
docker stop <CONTAINER-NAME>
```

**Open the invitation.** The invitation arrives in your mailbox. Its link
opens the invitation page. The names below are those of the English pages:

1. The invitation page welcomes you by name. Choose a password of 12 to 128
   characters and press "Save password".
2. The page "Set up the second step" shows a code to scan. Scan it with an
   authenticator app on your phone, or type the key the page shows into the
   app. Enter the code the app then shows, and press "Confirm".
3. The page shows ten recovery codes, once. Each works once, for when you
   cannot use the authenticator app. Keep them in your password manager, then
   press "I have saved them".
4. The page "Clients" opens, with your name in the top bar: you are signed in
   as the owner.

The invitation's link works once, for 7 days. If it is lost or has expired, or
went to a wrong address, see section 10.

**Check the exercise library on real phones.** The app's own tests upload only
videos made for the tests, play them in one browser on one computer, and never
reach YouTube or Vimeo. Whether a real phone's recording is accepted and plays
everywhere is your check. Do it here, on the host, even if you did it before on
a developer's computer: the proxy in front of the app on the host sets its own
limits on an upload and its own rules for what a page may play. You need an iPhone, an
Android phone and a PC, each signed in to the app at `https://<YOUR-DOMAIN>`.

1. On the iPhone, open "Library" and make a new exercise named, for example,
   "Test iPhone". Under the video, press "Film a video" and film something of
   less than 60 seconds. Save. You see the upload's progress, then the
   exercise's page, which says the video is being prepared; within about a
   minute, without reloading, the player appears.
2. On the Android phone, make an exercise "Test Android". Film a short video
   with the phone's own camera app first, then in the form press "Choose a
   video" and choose it from the phone's videos. Save, and wait for the player
   as in step 1.
3. On the PC, make an exercise "Test YouTube" with the address of a real
   YouTube video in the video field, and one "Test Vimeo" with the address of a
   real Vimeo video.
4. On the iPhone, on the Android phone and on the PC, open each of the four
   exercises. Each video must play inside the app, with picture and sound. In
   the two you uploaded, pause, move forward and move back: each must work.
5. When all is well, archive the four test exercises (the "Archive" button on
   each exercise's page).

If any step does not do what it says, write down which phone or computer,
which browser, which exercise and what you saw, and report it to the app's
developer before you rely on videos.

## 6. Choose the email service, inside the EU

The app sends invitations, password resets and links to set up the second
step. Each email holds the recipient's name and email address, so the service
that sends them must keep that data inside the EU. Choose one that:

- stores and processes your emails inside the EU, and signs a data processing
  agreement with you;
- lets you send through a mail server with a user name and password (SMTP);
- lets you send from an address on your own domain;
- answers within a few seconds. The app sends two emails at a time, and waits
  up to 30 seconds for each: a service that is slow holds up every email
  behind it, and when too many are waiting, new ones are dropped.

The service gives you its settings. They go into `deploy/.env`:

- `SMTP_HOST` — the mail server's address, such as `smtp.` followed by the
  service's domain.
- `SMTP_PORT` and `SMTP_SECURE` — the port and how the connection is
  encrypted. For port `465` set `SMTP_SECURE=true`: the connection is encrypted
  from the start. For port `587` set `SMTP_SECURE=false`: the connection starts
  plain, and the app then requires the switch to encryption, refusing to send
  otherwise.
- `SMTP_USER` — the user name of the mail server's login.
- `MAIL_FROM` — the address the emails come from, one plain address on your
  own domain, such as `herstelcoach@` followed by your domain.

The mail server's password is not in `.env`: it is the secret `smtp_password`,
which the script of section 2 asked for.

Your service also gives you DNS records that let it send for your domain
(usually called SPF and DKIM). Add them at your domain's DNS settings, as in
section 3, so the emails are not taken for spam.

**Changing a setting later.** Change it in `.env`, then restart the parts that
use it:

```sh
cd /opt/herstelcoach/deploy
```

```sh
docker compose up -d --wait
```

**Changing the mail password later.** Write the new password into its secret
file. The first command asks for it and does not show what you type. It drops
any space or tab before or after what you type, as the app does when it reads
the file, so type it without them; a password that really begins or ends with
one cannot be used here, so choose another at your email service:

```sh
sudo bash -c 'umask 077 && read -r -s -p "New mail password: " p && echo && printf "%s" "$p" > /etc/herstelcoach/secrets/smtp_password.new'
```

```sh
sudo chmod 0444 /etc/herstelcoach/secrets/smtp_password.new
```

```sh
sudo mv /etc/herstelcoach/secrets/smtp_password.new /etc/herstelcoach/secrets/smtp_password
```

Then restart the server, so it reads the new file:

```sh
cd /opt/herstelcoach/deploy
```

```sh
docker compose up -d --force-recreate --wait server
```

A plain `docker compose up -d` is not enough: the running server keeps the old
password until it is made anew, which `--force-recreate` does.

## 7. The daily backup, its encryption and its copies inside the EU

**What a backup is.** Each backup is two things in `/var/backups/herstelcoach`
with the same date and time, in UTC, in their names:

- `herstelcoach-<YYYYMMDDTHHMMSSZ>.dump`, one file holding the whole database;
- `herstelcoach-<YYYYMMDDTHHMMSSZ>.videos`, a folder holding every uploaded
  video, one folder per practice inside it.

Only their owner can read them. The folder keeps the newest 14 backups, each
dump with its videos folder; each new backup removes the oldest beyond those. A
backup that fails leaves neither, so the newest dump always shows when a
backup last worked.

The first backup copies every video. Each later one copies only the videos
that are new since the backup before it; a video already there is not copied
again but shared, as a "hard link": one file on the disk that appears in both
folders. So fourteen backups of the videos take about the room of one, plus
what was uploaded in those days. All of it lies on the host's own disk, beside
the database and the videos themselves (section 4).

A video that is removed from the app — replaced, or its exercise's video taken
away — lives on in every backup made while it was there: on the host for up to
fourteen backups, and in the copies you keep elsewhere until you delete them
(below).

**Copying the backup folder elsewhere keeps its hard links only if you say
so.** If you ever copy the whole folder `/var/backups/herstelcoach` to another
disk or host, use a tool that keeps hard links, such as `tar` or `rsync` with
`--hard-links`. A plain copy (`cp -r`, or most copy tools) makes each shared
video a full copy in every backup, up to fourteen times the room. The weekly
copy below packs one backup's videos with `tar`, which keeps them.

**Make one now, by hand.** Go to the deploy folder:

```sh
cd /opt/herstelcoach/deploy
```

```sh
docker compose run --rm -T cli backup
```

It prints the new dump's name and size. Its videos folder, of the same name
ending in `.videos`, is beside it.

**Every day, by itself.** First make the log file the nightly backup writes
to, readable by `root` only:

```sh
sudo install -m 0600 /dev/null /var/log/herstelcoach-backup.log
```

Then open the administrator's (`root`'s) scheduled tasks.
The first time, it asks which editor to use: choose `nano`:

```sh
sudo crontab -e
```

Add this line at the end, all on one line. It runs a backup every night at
03:00 (the host's clock, usually UTC), and adds to the log file
`/var/log/herstelcoach-backup.log` the date, Docker's own lines about the parts
it starts (lines that begin `Container` and end in `Running`, `Waiting`,
`Healthy`, `Creating` or `Created`), and the backup's line, which ends in
`bytes`:

```text
0 3 * * * date -u >> /var/log/herstelcoach-backup.log; cd /opt/herstelcoach/deploy && docker compose run --rm -T cli backup >> /var/log/herstelcoach-backup.log 2>&1
```

Save with Ctrl-O and Enter, and close with Ctrl-X. Check that it is there:

```sh
sudo crontab -l
```

**The weekly check.** Nothing warns you when backups stop. Once a week, look:

1. The newest backup. The command prints one line, the newest dump's path,
   `/var/backups/herstelcoach/herstelcoach-<STAMP>.dump`; its date (the eight
   digits after `herstelcoach-`) must be today's or yesterday's. It asks for
   `*.dump` because each dump's videos folder sorts after it, and would
   otherwise be the last line:

   ```sh
   sudo sh -c 'ls /var/backups/herstelcoach/*.dump' | tail -n 1
   ```

2. The end of the backup log. Each night adds a date, Docker's lines that
   begin `Container`, and the backup's line with the file's name and size,
   ending in `bytes`. A date with no line ending in `bytes` after it is a
   night the backup failed: the lines under that date say why. After a restore,
   Docker's warning about the old volume is there too, until you remove that
   volume (section 9):

   ```sh
   sudo tail -n 20 /var/log/herstelcoach-backup.log
   ```

3. Emails that were not sent because too many were waiting. The server writes
   `background job dropped` each time. In the deploy folder, this prints every
   such line in the server's log, and nothing when there is none:

   ```sh
   cd /opt/herstelcoach/deploy
   ```

   ```sh
   docker compose logs server | grep 'background job dropped'
   ```

   The server's log keeps about the last 30 MB, so this looks back only so far.
   A line means someone did not get a password reset or a setup link; they
   can ask again. If it happens often, your email service answers too slowly
   (section 6).

4. The disk. The videos, the database and the backups share it (section 4).
   The first command shows how full it is, in the column `Use%`; the second
   prints a line for each upload the server refused because the disk was
   nearly full, and nothing when there is none:

   ```sh
   df -h /
   ```

   ```sh
   docker compose logs server | grep 'want of disk space'
   ```

   When the disk is more than about three-quarters full, or the second command
   prints a line, give the host a larger disk at your provider.

5. Uploads that held a place for 10 minutes (section 4, "A known gap: a very
   slow upload"). The command prints one line per such upload, and nothing
   when there is none:

   ```sh
   docker compose logs server | grep 'upload place held long'
   ```

   Each line names the account by its number after `"accountId":`: 36
   characters of digits, letters `a` to `f` and dashes. This shows that
   account's name, email address and practice. Paste only those 36 characters
   in place of `<ACCOUNT-ID>`, between the single quotes; anything else is
   refused:

   ```sh
   docker compose exec db psql -U postgres -d herstelcoach -c "select a.name, a.email, o.name as practice from accounts a join organisations o on o.id = a.organisation_id where a.id = '<ACCOUNT-ID>'::uuid"
   ```

   Ask that practitioner whether they were uploading over a slow connection
   then; if so, nothing is wrong. If they were not, or it keeps happening,
   choose "Deactivate" for them on the practitioners page: they are signed out
   everywhere and cannot sign in. If the account belongs to another practice
   than yours on this host, you cannot deactivate it in the app: tell that
   practice's owner, who can; meanwhile the restart below frees the places. An upload of theirs still running holds its
   place until it ends; to free the places at once, restart the server with
   `docker compose up -d --force-recreate --wait server`, which also breaks off
   everyone else's uploads in progress.

6. A copy of the videos volume left from a restore (section 9). The command
   prints its folder when one is there, and an error when there is none:

   ```sh
   sudo ls -d /var/backups/herstelcoach-videos-kept
   ```

   If it is there and the restore is more than a week old, remove it
   (`sudo rm -r /var/backups/herstelcoach-videos-kept`) — unless it is kept as
   evidence of a break-in that is still being looked into.

**Volumes you must never remove.** Docker keeps the database in the volume
that `DB_VOLUME` in `.env` names (`herstelcoach-db` until a restore), the
uploaded videos in the volume `herstelcoach_videos`, and the proxy's HTTPS
certificates in the volume `herstelcoach_caddy-data`. Never run a
`docker compose down` with `-v` or `--volumes`, which can remove them, and
never remove `herstelcoach_caddy-data`: the proxy would have to ask for new
certificates, and the certificate authority allows only a few new ones per
domain per week, so the site could be unreachable over HTTPS for days. A
database volume is removed only where sections 4 and 9 say so, and the videos
volume only where section 9 says so.

**Encrypt a copy before it leaves the host.** The backups on the host are lost
with the host. Keep copies elsewhere too, encrypted, and only on storage inside
the EU. Do this at least once a week, after the weekly check.

The first time only, make the passphrase that encrypts the copies. It is kept
in a file only `root` can read, so it never appears on a command line:

```sh
sudo sh -c 'umask 077 && set -C && openssl rand -base64 32 > /root/herstelcoach-backup-passphrase'
```

If the file is already there, this command refuses to write over it and says
so. That is on purpose: a new passphrase would make every copy made so far
unreadable. Never delete the file to make a new one.

```sh
sudo chown root:root /root/herstelcoach-backup-passphrase
```

```sh
sudo chmod 0600 /root/herstelcoach-backup-passphrase
```

Check that it holds a passphrase. The command prints `PASSPHRASE-OK`; if it
prints nothing, the file is empty: stop and ask for help before you make any
copy, because a copy made with an empty passphrase is not protected:

```sh
sudo test -s /root/herstelcoach-backup-passphrase && echo PASSPHRASE-OK
```

Show it once, and copy it into your password manager. Without it, no copy can
ever be read again:

```sh
sudo cat /root/herstelcoach-backup-passphrase
```

When it is in your password manager, wipe it from the screen:

```sh
clear
```

Keep the passphrase only in your password manager: never in the place where
you keep the encrypted copies.

To make a copy, make a folder for copies in your own home folder (once):

```sh
mkdir -p ~/herstelcoach-copies
```

A copy is of one backup, both of its parts: the dump and its videos folder.
Find the newest backup's dump:

```sh
sudo sh -c 'ls /var/backups/herstelcoach/*.dump' | tail -n 1
```

Its name holds the backup's date and time, such as `20261217T030001Z` in
`herstelcoach-20261217T030001Z.dump`. In the commands below, put that in place
of `<STAMP>`, everywhere it appears.

The copies need room on the host's disk, in your home folder: about the size
of the backup's videos folder, plus the dump. The first command shows the
folder's size, the second how much room the disk has left (the column
`Avail`); if the first is near the second, free room first or give the host a
larger disk:

```sh
sudo du -sh /var/backups/herstelcoach/herstelcoach-<STAMP>.videos
```

```sh
df -h ~
```

Encrypt the dump into your copies folder. The command ends by printing
`ENCRYPTED-OK`, and only when it worked:

```sh
sudo gpg --symmetric --batch --passphrase-file /root/herstelcoach-backup-passphrase --pinentry-mode loopback --output ~/herstelcoach-copies/herstelcoach-<STAMP>.dump.gpg /var/backups/herstelcoach/herstelcoach-<STAMP>.dump && echo ENCRYPTED-OK
```

If the last line is not `ENCRYPTED-OK`, delete what it wrote
(`sudo rm -f ~/herstelcoach-copies/herstelcoach-<STAMP>.dump.gpg`) and run it
again.

Make the encrypted copy yours, so you can download it:

```sh
sudo chown "$USER": ~/herstelcoach-copies/herstelcoach-<STAMP>.dump.gpg
```

Then the videos folder. gpg encrypts a single file, so this command first packs
the folder into one with `tar`, which keeps the files' owners, rights and hard
links, and encrypts that with the same passphrase. It ends by printing
`ENCRYPTED-OK`, and only when both steps worked:

```sh
sudo bash -o pipefail -c 'tar --create --numeric-owner --directory /var/backups/herstelcoach herstelcoach-<STAMP>.videos | gpg --symmetric --batch --passphrase-file /root/herstelcoach-backup-passphrase --pinentry-mode loopback --output -' > ~/herstelcoach-copies/herstelcoach-<STAMP>.videos.tar.gpg && echo ENCRYPTED-OK
```

If the last line is not `ENCRYPTED-OK`, delete what it wrote
(`rm ~/herstelcoach-copies/herstelcoach-<STAMP>.videos.tar.gpg`) and run it
again. This copy is already yours. It holds every video of that backup, so it
can be large: about the size of all the videos together.

Before you take the copies off the host, check that each can be read back with
the passphrase, whole and unchanged. Nothing is written; the first command
prints `VERIFIED` for the dump's copy, the second for the videos' copy, each
only when it decrypted whole and, for the videos, unpacked as a whole:

```sh
sudo gpg --decrypt --batch --passphrase-file /root/herstelcoach-backup-passphrase --pinentry-mode loopback ~/herstelcoach-copies/herstelcoach-<STAMP>.dump.gpg > /dev/null && echo VERIFIED
```

```sh
sudo bash -o pipefail -c "gpg --decrypt --batch --passphrase-file /root/herstelcoach-backup-passphrase --pinentry-mode loopback $HOME/herstelcoach-copies/herstelcoach-<STAMP>.videos.tar.gpg | tar --list --file - > /dev/null" && echo VERIFIED
```

If either does not print `VERIFIED`, or gpg prints a line with `WARNING`,
`failed` or `bad` in it, delete that copy and make it again; never keep a copy
that did not verify.

On your own computer, download both into the current folder. Choose a folder
that no cloud service copies for you (not iCloud, OneDrive, Dropbox or the
like): such a service may keep the files outside the EU:

```sh
scp <YOUR-USER-NAME>@<YOUR-DOMAIN>:herstelcoach-copies/herstelcoach-<STAMP>.dump.gpg .
```

```sh
scp <YOUR-USER-NAME>@<YOUR-DOMAIN>:herstelcoach-copies/herstelcoach-<STAMP>.videos.tar.gpg .
```

Upload both to your storage inside the EU, side by side, then delete them from
your own computer. Back on the host, delete them from your copies folder:

```sh
rm ~/herstelcoach-copies/herstelcoach-<STAMP>.dump.gpg ~/herstelcoach-copies/herstelcoach-<STAMP>.videos.tar.gpg
```

**Delete copies after 30 days.** At your storage, delete every copy older than
30 days — both files of it, the `.dump.gpg` and the `.videos.tar.gpg` — by
hand, each time you add one: look through the list of copies there and remove
what is older. Nothing does this for you, so make it part of the weekly check.
Data the app has removed should not live on in old copies; a removed video
lives on in every copy that holds it until you delete that copy.

## 8. Keep a copy of the second-step key off the host

The secret `second_step_key` encrypts every practitioner's authenticator
secret. The backups hold those secrets only encrypted, so a backup is of no use
for signing in with an authenticator app without this exact key. Keep a copy
of it, and of its name, in your password manager, and nowhere near the backup
copies.

Show the key and copy it into your password manager:

```sh
sudo cat /etc/herstelcoach/secrets/second_step_key
```

When it is in your password manager, wipe it from the screen:

```sh
clear
```

Show its name, and copy the value after `=` beside it:

```sh
grep SECOND_STEP_KEY_ID /opt/herstelcoach/deploy/.env
```

**Never change `second_step_key` or `SECOND_STEP_KEY_ID` once people have set
up their authenticator apps.** The app would refuse every code their apps
show, because it could no longer read their stored secrets. Recovery codes
would still work.

If the key is lost all the same — a new host without the copy from your
password manager — every authenticator app has to be set up again. As the
owner, get in with one of your recovery codes, or with the owner-recovery
command of section 10, and set up your own second step again. Then, on the
practitioners' screen, choose "Reset the second step" for each practitioner:
their next sign-in emails them a link to set it up again.

## 9. Restore a backup

A restore puts the database back as it was when a backup was made. Use it when
the database is lost or damaged, or on a new host after the old one is lost.
Do not do it around 03:00, when the nightly backup of section 7 runs: a backup
made halfway through a restore would be one of an empty database.

**Restore only a backup you made and kept yourself.** A restore replays the
file's contents as the database's owner, which can change anything in the
database, including what keeps one practice's data from another's. A backup
file from anywhere else is not to be trusted.

**What a restore does.**

- Everything entered after the backup was made is gone.
- Data removed after the backup was made comes back. If something was removed
  on purpose since then, remove it again.
- The uploaded videos come back as the backup holds them, or stay as they are:
  you choose, in "Choose what happens to the videos" below. A video uploaded
  after the backup was made is gone, with the change to its exercise.
- Everyone is signed out. Every invitation, password-reset link and
  second-step setup link sent before the restore stops working. Send
  invitations again with "Send the invitation again" in the app, or, for the
  owner's own invitation, with `owner-recovery` (section 10). Someone who had
  asked for a password reset or a setup link asks again.
- A recovery code that was used after the backup was made counts as unused
  again. If a code was used because a phone was lost or stolen, reset that
  person's second step after the restore: for a practitioner on the
  practitioners page in the app, for the owner with `owner-recovery`
  (section 10). They then set up again and get new codes.

**On a new host**, first follow sections 1 to 3 and section 6, with all of
section 2: the code, the secrets, the backup folder and `.env`. Then, before
you start anything, put back the second-step key you kept (section 8) in place
of the new one the script made. The second command asks for it and does not
show what you type:

```sh
sudo rm /etc/herstelcoach/secrets/second_step_key
```

```sh
sudo bash -c 'umask 077 && read -r -s -p "Second-step key: " k && echo && printf "%s" "$k" > /etc/herstelcoach/secrets/second_step_key'
```

```sh
sudo chmod 0444 /etc/herstelcoach/secrets/second_step_key
```

And in `deploy/.env`, set `SECOND_STEP_KEY_ID` to the name you kept with it.
On a new host, `docker compose down` in the steps below has nothing to stop,
and that is fine.

**If the backup is an encrypted copy**, bring it back into the backup folder
first: both of its files, the dump's `.dump.gpg` and the videos'
`.videos.tar.gpg` (section 7). In the commands below, put the copy's date and
time, such as `20261217T030001Z`, in place of `<STAMP>`, everywhere it
appears. On your own computer, upload both to your home folder on the host:

```sh
scp herstelcoach-<STAMP>.dump.gpg <YOUR-USER-NAME>@<YOUR-DOMAIN>:
```

```sh
scp herstelcoach-<STAMP>.videos.tar.gpg <YOUR-USER-NAME>@<YOUR-DOMAIN>:
```

If the videos' copy is lost, upload the dump's alone: the restore can bring
back the database without the videos ("Choose what happens to the videos",
below).

On a new host, put the backup passphrase back first. The command asks for it
and does not show what you type; paste it from your password manager:

```sh
sudo bash -c 'umask 077 && set -C && read -r -s -p "Backup passphrase: " p && echo && printf "%s\n" "$p" > /root/herstelcoach-backup-passphrase'
```

Check that it holds the passphrase. The command prints `PASSPHRASE-OK`; if it
prints nothing, the file is empty: remove it (`sudo rm
/root/herstelcoach-backup-passphrase`) and put the passphrase back again:

```sh
sudo test -s /root/herstelcoach-backup-passphrase && echo PASSPHRASE-OK
```

First look whether the backup folder still holds the backup this copy was
made from, under the same names without `.gpg`:

```sh
sudo ls /var/backups/herstelcoach
```

**If `herstelcoach-<STAMP>.dump` is in that list, do not decrypt the dump:**
the original is still there. Likewise, if `herstelcoach-<STAMP>.videos` is in
the list, do not decrypt the videos. Delete each copy you uploaded whose
original is there (`rm ~/herstelcoach-<STAMP>.dump.gpg`,
`rm ~/herstelcoach-<STAMP>.videos.tar.gpg`), and decrypt only what is missing.

Each command below first makes sure nothing of its name is there yet, and
then prints `DECRYPTING`. If it prints nothing at all, something of that name
is already there and the command did nothing: do not remove anything, and go
back to the list above.

To decrypt the dump straight into the backup folder, which only its owner can
open: the command ends by printing `DECRYPTED-OK`, and only when the copy
decrypted whole and unchanged:

```sh
sudo test ! -e /var/backups/herstelcoach/herstelcoach-<STAMP>.dump && echo DECRYPTING && sudo gpg --decrypt --batch --passphrase-file /root/herstelcoach-backup-passphrase --pinentry-mode loopback --output /var/backups/herstelcoach/herstelcoach-<STAMP>.dump ~/herstelcoach-<STAMP>.dump.gpg && echo DECRYPTED-OK
```

**If it printed `DECRYPTING` but the last line is not `DECRYPTED-OK`, or gpg
prints a line with `WARNING`, `failed` or `bad` in it, stop.** The copy is
damaged, was changed, or the passphrase is not the one it was made with. Do
not restore it. Remove what the command wrote, and take another copy. (The
command ran only because no file of this name was there, so what is there now
is only what it wrote.)

```sh
sudo rm -f /var/backups/herstelcoach/herstelcoach-<STAMP>.dump
```

Only after `DECRYPTED-OK`, give the file to the backup's user:

```sh
sudo chown 1000:1000 /var/backups/herstelcoach/herstelcoach-<STAMP>.dump
```

```sh
sudo chmod 0600 /var/backups/herstelcoach/herstelcoach-<STAMP>.dump
```

```sh
rm ~/herstelcoach-<STAMP>.dump.gpg
```

The videos come back in two steps: first the copy is decrypted into one file in
`root`'s own folder, and only when that worked is it unpacked beside its dump.
That needs room for the videos twice over for a moment; check with
`df -h /` that the disk has it. The first command ends by printing
`DECRYPTED-OK`, and only when the copy decrypted whole and unchanged:

```sh
sudo test ! -e /root/herstelcoach-<STAMP>.videos.tar && echo DECRYPTING && sudo sh -c "umask 077 && gpg --decrypt --batch --passphrase-file /root/herstelcoach-backup-passphrase --pinentry-mode loopback --output /root/herstelcoach-<STAMP>.videos.tar $HOME/herstelcoach-<STAMP>.videos.tar.gpg" && echo DECRYPTED-OK
```

The decrypted file holds every video in the clear, readable by `root` alone.
If you stop here, for whatever reason, remove it:
`sudo rm /root/herstelcoach-<STAMP>.videos.tar`.

**If it printed `DECRYPTING` but the last line is not `DECRYPTED-OK`, or gpg
prints a line with `WARNING`, `failed` or `bad` in it, stop** for the same
reasons. Remove what it wrote, and take another copy:

```sh
sudo rm -f /root/herstelcoach-<STAMP>.videos.tar
```

Only after `DECRYPTED-OK`, unpack it beside its dump, as the folder
`herstelcoach-<STAMP>.videos` with its owner and rights as they were. The
command ends by printing `UNPACKED-OK`:

```sh
sudo test ! -e /var/backups/herstelcoach/herstelcoach-<STAMP>.videos && echo UNPACKING && sudo tar --extract --numeric-owner --file /root/herstelcoach-<STAMP>.videos.tar --directory /var/backups/herstelcoach && echo UNPACKED-OK
```

If it printed `UNPACKING` but not `UNPACKED-OK`, tar says why; usually the disk
is full. Remove what it unpacked, make room, and run it again:

```sh
sudo rm -rf /var/backups/herstelcoach/herstelcoach-<STAMP>.videos
```

After `UNPACKED-OK`, remove the decrypted file and the uploaded copy:

```sh
sudo rm /root/herstelcoach-<STAMP>.videos.tar
```

```sh
rm ~/herstelcoach-<STAMP>.videos.tar.gpg
```

**The steps.** Go to the deploy folder:

```sh
cd /opt/herstelcoach/deploy
```

Find the backup to restore. The command lists the backups' dumps, newest last:

```sh
sudo sh -c 'ls /var/backups/herstelcoach/*.dump'
```

Each name holds its backup's date and time, such as `20261217T030001Z` in
`herstelcoach-20261217T030001Z.dump`. Usually you restore the newest. **After
someone broke in, or when you suspect it, choose the newest backup made before
the break-in**, never one made after it: a later backup may hold what they
changed. In the commands below, put the one you restore in place of `<STAMP>`,
everywhere it appears. See whether its videos folder is there; the command
prints the folder's name when it is, and `No such file or directory` when it
is not. Its answer decides whether the videos volume may be removed below:

```sh
sudo ls -d /var/backups/herstelcoach/herstelcoach-<STAMP>.videos
```

**Choose what happens to the videos.** The videos live in one Docker volume,
`herstelcoach_videos`. Unlike the database, it has no setting such as
`DB_VOLUME` that gives it a new name: there is only the one. A restore either
fills it from the backup's videos folder, or leaves it exactly as it is. To
fill it, the restore needs it empty: it refuses a videos volume holding any
video, and changes nothing then. So choose one of two ways:

- **With the videos — the usual way.** Only when the `ls -d` command above
  printed the folder's name. You remove the videos volume below, and the
  restore fills a new, empty one from the folder. Videos uploaded after the
  backup was made are in the volume alone: removing it loses them, as the
  restore loses their exercises, which the backup does not hold either. Copy
  the volume aside first (below) if you may need them. **Always take this way
  after someone broke into the server, or when you suspect it**: a video file
  in the old volume may have been changed, and a kept file plays for its
  exercise as it is.
- **Without the videos.** The restore brings back the database alone and
  leaves the videos volume as it is. Take this way when the backup's videos
  folder is lost, or when only the database was lost and the videos volume is
  intact and you trust what is in it. Never keep the volume after a break-in:
  if the backup's videos folder is lost then too, copy the volume aside, remove
  it, and restore without the videos into the new, empty one; every uploaded
  video is then listed, to be uploaded again from the practitioners' own
  recordings.

Whichever way you take, the restore then lists every exercise left without its
video (below).

**A break-in on the host itself.** Everything above is about a break-in into
the app. If someone got into the host — logged in over SSH, or ran commands on
it — nothing on it can be trusted any more, its backups included: rent a new
host, and restore there ("On a new host", above) from a copy you kept off the
host, made before the break-in. Keep the old host switched off but not
deleted, in case it must be looked into.

Stop the app:

```sh
docker compose down
```

Give the database a new, empty volume, so the restore never touches the old
one. Open `.env`:

```sh
nano .env
```

and change the line `DB_VOLUME=herstelcoach-db` to a name not used before,
such as `DB_VOLUME=herstelcoach-db-2` (and `-3` the next time). Save with
Ctrl-O and Enter, and close with Ctrl-X.

**Copy the videos volume aside, if you may need it.** Removing the volume
below deletes its videos for good. Copy it aside first when it may hold videos
you need — uploaded since the backup was made — or after a break-in, when it
may have to be looked into; removing it destroys that evidence. The copy needs
as much room on the disk as the volume holds. The first command shows the
volume's size (its last column), the second how much room the disk has left
(the column `Avail`):

```sh
docker system df -v | grep herstelcoach_videos
```

```sh
df -h /
```

First make sure no earlier copy is in the way, so this one is never mixed
with it. The command prints `FREE` when the place is free. If it prints
nothing, an earlier copy is there: remove it if you no longer need it
(`sudo rm -r /var/backups/herstelcoach-videos-kept`), or ask for help before
you go on:

```sh
sudo test ! -e /var/backups/herstelcoach-videos-kept && echo FREE
```

Make the folder for the copy, closed to everyone but the app's user:

```sh
sudo install -d -m 0700 -o 1000 -g 1000 /var/backups/herstelcoach-videos-kept
```

Copy the volume into it, read-only, with the app's own image, which may do
nothing else meanwhile. The command ends by printing `COPIED`, and only when
the copy worked:

```sh
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges -v herstelcoach_videos:/from:ro -v /var/backups/herstelcoach-videos-kept:/to herstelcoach-server cp -a /from/. /to/ && echo COPIED
```

Then compare the copy with the volume. The command prints `SAME` only when
every file and folder is the same in both; otherwise it names what differs:

```sh
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges -v herstelcoach_videos:/from:ro -v /var/backups/herstelcoach-videos-kept:/to:ro herstelcoach-server diff -r /from /to && echo SAME
```

**If you do not see both `COPIED` and `SAME`, do not remove the volume.** The
disk may be full: make room, remove the half-made copy
(`sudo rm -r /var/backups/herstelcoach-videos-kept`) and start this copy again
from the `FREE` check.

The copy holds personal data, as the volume did. Remove it once you no longer
need it, at the latest a week after the restore; the weekly check (section 7)
reminds you. A copy kept after a break-in, as evidence, is removed once it is
no longer needed as such. Never open, play or run anything in a copy made
after a break-in: a file in it may have been made to harm whoever opens it.
To remove it:
`sudo rm -r /var/backups/herstelcoach-videos-kept`.

**With the videos only**: remove the videos volume — **only if the `ls -d`
command above printed the folder's name, and, if you copied the volume aside,
only after that copy printed both `COPIED` and `SAME`.** If the `ls -d` printed
`No such file or directory`, do not remove it: the backup has no videos to fill a new one, and
the volume holds the only copy; restore without the videos instead. (After a
break-in, as said above, copy it aside first and then remove it.) Removing it
deletes the videos on the host for good; the backup's videos folder holds those
made before the backup. On a new host there is no such volume yet, and the
command says so; that is fine:

```sh
docker volume rm herstelcoach_videos
```

Start only the database. On the new volume it makes the two database roles and
an empty database:

```sh
docker compose up -d db
```

The command returns as soon as the database has started, before it is ready;
the restore below waits for it by itself. If this first start on the new volume
fails, as "When it does not start" in section 4 describes, run
`docker compose down`, remove the new volume with `docker volume rm` and the
new name (never the old one), fix the file, and run `docker compose up -d db`
again.

Load the backup. On a new host, this first builds the app, which takes several
minutes. **With the videos:**

```sh
docker compose run --rm -T restore /backups/herstelcoach-<STAMP>.dump
```

**Without the videos:**

```sh
docker compose run --rm -T restore --without-videos /backups/herstelcoach-<STAMP>.dump
```

When it succeeds, its last line is `restore.sh: exercises with a ready video
but no file:` followed by a number, and `echo $?` right after it prints `0`.
Its output can quote a row of the backup's data when a load fails: never paste
it into an email or a ticket.

**Reading the list of exercises without their video.** Each line before the
last that begins `video file missing:` names one exercise whose video was
ready in the backup but has no file in the videos volume now:

```text
video file missing: exercise <EXERCISE-ID> of organisation <PRACTICE-ID>, video <VIDEO-ID>
```

The last line counts them. With the videos it is usually `0`; a line then
means a video that was uploaded and replaced again while that backup was being
made. Without the videos, a kept volume lists only the videos it lacks,
and an empty one lists every uploaded video. Such an exercise's page says the
video cannot be played; nothing else is wrong with it. Keep the list. Once the
app is running again, open each exercise at
`https://<YOUR-DOMAIN>/library/<EXERCISE-ID>`, signed in as yourself or as the
practitioner who made it, press "Edit", and upload its video again or remove
it.

The restore is all or nothing: it first checks that the database is empty and
that its roles are as they should be, and stops at the first error. For a
backup the backup command made, that leaves the database as it was. If it
refuses, its message says why; a database that already holds tables means
`DB_VOLUME` was not changed. **After any restore that refused or failed, do not
restore into the same volume again.** Run `docker compose down`, change
`DB_VOLUME` to the next new name (`-3`, say), start the database and restore
again. The failed attempt's volume, under the name you had set for it, can
then be removed with `docker volume rm` and that name — never the volume the
app was running on before the restore (`herstelcoach-db` the first time).

Two refusals about the videos are the exception. The restore checks them
before it touches the database, so after either you fix what it names and run
the same restore command again, into the same database volume:

- `restore refused: the video directory /videos is not empty; it holds` and a
  name. If the name begins `.herstelcoach-restore.`, an earlier restore was
  stopped halfway and left its holding folder: remove it with the command
  below. Any other name means the videos volume still holds videos. This
  refusal comes before the check that the backup's videos folder is there, so
  check that first, with the `ls -d` command of "The steps". Only if it printed
  the folder's name, copy the volume aside if you may need it, and remove it as
  "With the videos only" above says — after the copy printed both `COPIED` and
  `SAME`, if you made one. If it printed `No such file or directory`, keep the
  volume and restore without the videos. **After a break-in, never keep the
  volume**: copy it aside (`COPIED` and `SAME`), remove it, and restore into
  the new, empty one — with the videos if the backup's folder is there,
  without them if it is not.
- `restore refused: the backup's video folder` … `is not there as a folder`:
  the backup's videos folder is missing. Bring it back from its encrypted copy
  (above), or restore without the videos.

A restore that was stopped halfway — the terminal closed, the host restarted —
can leave a holding folder named `.herstelcoach-restore.` followed by a number
and `.partial` in the videos volume. This removes every such folder. Run it
only when no restore is running:

```sh
docker compose run --rm -T --entrypoint sh restore -c 'rm -rf -- /videos/.herstelcoach-restore.*.partial'
```

One failure comes after the database is loaded: `restore.sh restored the
database but could not move every video into /videos`, with the list and
status `1`, usually because the disk is full. Make room first (section 4,
"Uploaded videos, the disk and the memory"), then do the restore again from
the start: a new `DB_VOLUME` name, and the videos volume removed.

When it succeeds, start the rest of the app:

```sh
docker compose up -d --wait
```

Check its health as in section 4, then sign in.

The old volume still holds the database as it was before (on a new host there
is none). Until you remove it, every `docker compose` command prints a warning
that the volume "carries the compose label" but "does not match the compose
file". That is expected, and goes away with the volume. Keep the old volume
until you are sure the restore is right, and no longer than a week: it holds
everything the app has stored, also what was removed since. To remove it then,
with the old name — the value `DB_VOLUME` had before you changed it,
`herstelcoach-db` the first time — which is final:

```sh
docker volume rm <OLD-VOLUME-NAME>
```

If you decrypted a copy for this restore, remove what you decrypted from the
backup folder once the app works again. Make a new backup first (section 7,
"Make one now, by hand"), so the folder is never without one; then:

```sh
sudo rm /var/backups/herstelcoach/herstelcoach-<STAMP>.dump
```

```sh
sudo rm -r /var/backups/herstelcoach/herstelcoach-<STAMP>.videos
```

## 10. Recover the owner's access

The owner-recovery command helps the owner back in when they cannot get in
alone. Go to the deploy folder:

```sh
cd /opt/herstelcoach/deploy
```

```sh
docker compose run --rm -T cli owner-recovery
```

What it does depends on whether the owner has set a password yet.

- **The owner has not set a password yet**: the invitation is lost, has
  expired, was never sent, or went to a wrong address. The command makes a new
  invitation and emails it; the earlier link stops working. It prints:

  ```text
  Made the owner a new invitation and sent it by email; the earlier link no longer works.
  ```

  If the invitation went to a wrong address, give the right one:

  ```sh
  docker compose run --rm -T cli owner-recovery --email '<RIGHT-EMAIL-ADDRESS>'
  ```

  It then prints `Corrected the owner's email address and made a new
  invitation and sent it by email; the earlier link no longer works.`

- **The owner has set a password**, and can no longer give a code from the
  authenticator app. The command resets the owner's second step, ends all
  their sessions, so they are signed out everywhere, and clears their failed
  sign-in attempts. It prints:

  ```text
  Reset the owner's second step and ended their sessions. Their next sign-in sends a setup link by email; if none arrives, one was made in the last 5 minutes: sign in again after that.
  Cleared the failed sign-in attempts for the owner's address.
  ```

  The owner then signs in with their password, and the sign-in page says that
  an email with a link to set up the second step was sent. Opening the link
  and pressing "Continue" leads through steps 2 to 4 of "Open the invitation"
  in section 5.

  The command never changes the address of an owner who has set a password.
  With `--email`, it refuses: `Nothing changed: the owner has set a password,
  so their email address cannot be corrected here.`

A forgotten password needs no command: "Forgot your password?" on the sign-in
page sends a link to choose a new one.

**What the exit status means.** As for setup, `echo $?` right after the
command shows it:

- `0` — everything was done, the email sent included.
- `1` — refused, failed, or done only in part; the command printed why. After
  a new invitation, a line that begins `Invitation email not sent` means the
  invitation was made but not sent: check the email settings (section 6) and
  run `owner-recovery` again. After a reset, a line that begins `Failed sign-in
  attempts not cleared` means the reset stands; the attempts lapse within 15
  minutes. Run the command again only while the owner has not signed in since,
  because it resets the second step again.
- `2` — called wrongly; nothing was read or changed. The usage line it prints
  says `pnpm cli owner-recovery`; on the host that is `docker compose run --rm
  -T cli owner-recovery` (section 5).

**When the owner's mailbox itself is lost.** No command can help then. Every
way back into the owner's account passes through their mailbox: the recovery
clears the second step, and the second step is set up again only through a
link sent by email. For an owner who has not set a password yet, the command
can send a new invitation to a corrected address; but an owner who has set a
password keeps their address, and no command changes it. An owner who has lost
their mailbox must first get it back from their email provider, and then run
the recovery above.

## 11. Install a new version

Choose a quiet moment: for the short time it takes to stop the server and start
the new one, the app answers with a general error.

Go to the deploy folder, and make a backup first:

```sh
cd /opt/herstelcoach/deploy
```

```sh
docker compose run --rm -T cli backup
```

Update the host itself. Ubuntu's automatic updates do not cover Docker, so
this is where Docker gets its fixes:

```sh
sudo apt-get update
```

```sh
sudo apt-get upgrade -y
```

If a screen asks which services to restart, press Enter to accept what it
proposes. If Docker itself is updated, the app's containers restart with it and
the app is away for a moment.

Download the new version:

```sh
cd /opt/herstelcoach
```

```sh
git pull
```

See whether the new version needs a setting that `.env` does not have yet. A
missing setting stops every `docker compose` command, the nightly backup's
too, which then fails each night until you add it. In the deploy folder, the
second command prints the name of each setting the example has and `.env`
lacks, and nothing when none is missing:

```sh
cd /opt/herstelcoach/deploy
```

```sh
for name in $(sed -n 's/^\([A-Z_]*\)=.*/\1/p' production.env.example); do grep -q "^$name=" .env || echo "$name"; done
```

Add each name it prints to `.env` with `nano .env`, with the value and the
comment above it in `production.env.example`. The version that brought the
video library added one: `SERVER_MEMORY_LIMIT` (section 2).

Fetch the newest database image, and build the app's own images on the newest
base images, so the software inside the containers gets its fixes too.
`--ignore-buildable` leaves out the two images the app builds itself, which a
plain `pull` would complain it cannot find:

```sh
cd /opt/herstelcoach/deploy
```

```sh
docker compose pull --ignore-buildable
```

```sh
docker compose build --pull
```

Start it. It brings the database up to date before the new server starts, and
returns once every part is healthy. Every `docker compose up` that starts the
server runs that step first, also when nothing is new; it then changes
nothing:

```sh
docker compose up -d --wait
```

If the file `/var/run/reboot-required` exists, an update needs the host to
start again. This command restarts the host only when that file is there, and
does nothing otherwise; after a restart your connection drops, and the app
comes back by itself:

```sh
test -e /var/run/reboot-required && sudo reboot
```

**Do this once a month, also when the app has no new version.** `git pull`
then says "Already up to date", and the other commands still bring in the
fixes for Docker, for the database and for the web server in front of the app.

Check its health as in section 4. If the command stops and names a variable,
the new version needs a setting that `.env` does not have yet: find it in
`production.env.example`, add it to `.env`, and run the command again.

**What stopping the server does.** To replace the server, Docker tells it to
stop and gives it 30 seconds.

- The server finishes the requests it is answering. 20 seconds in, it closes
  every connection still open: a request it is still answering then fails for
  the person who sent it, who tries again. It can leave one error line in the
  server's log.
- It then sends the emails it still has queued. An email still queued when
  Docker ends the server at 30 seconds — a password reset or a second-step
  setup link — is not sent. The person asks again; for a password reset, after
  5 minutes, because the link already stored holds a new one back that long.
- A video upload still being sent fails; the practitioner's form says it did
  not arrive and offers to try again. A video still being converted is
  stopped, and its exercise shows that the video could not be used, within 15
  minutes of its upload; the practitioner uploads it again.

**A stop that hangs.** Docker ends the server by itself after 30 seconds. If
you cannot wait, there are two ways out, both at the price of the emails still
queued. In a second terminal on the host:

```sh
cd /opt/herstelcoach/deploy
```

The first sends the stop a second time. A server started by hand ends at once
on a second stop; whether it does inside its container has not been tested,
because the container check (section 12) could not make a stop hang:

```sh
docker compose kill --signal SIGTERM server
```

The second always works: it ends the server at once, whatever a second stop
does.

```sh
docker compose kill server
```

After either of these, Docker does not start the server again by itself, and
the app answers with a general error until you run
`docker compose up -d --build --wait` again. That command builds the app and
starts a new server each time, even when nothing has changed.

## 12. The container check

Before any host existed, the files this guide uses were run once on the
owner's computer, with Docker Desktop, in what the project calls the container
check. It ran on 2026-12-15, and again on 2026-12-17 once the exercise
library's videos had come in, each time on the local version of the stack: the
same files plus one that changes them for a developer's computer. There the
server ran in development mode, over plain HTTP, at `http://localhost:8480` in
place of your domain name, publishing its port on the computer itself only,
with a mail viewer in place of an email service. Each run started from a fresh
copy of the code, with nothing of the app left on Docker. Every step passed
both times, and no file needed a fix. After the second run, this guide's size
of a converted video was widened, in the text only, without running the check
again. Where a command did something this guide had not said, the section that
gives the command now says it. What ran and
what it showed, in this order:

1. **The stack starts.** `pnpm stack:init`, then `pnpm stack:up`: the
   database, the server, the proxy and the mail viewer came up healthy from
   those two commands, and the `cli` part brought the database up to date and
   finished with status 0. The database's first start made the app's two
   database accounts and closed the database to everyone but those two and
   the database's own administrator. The videos volume was made with the
   server as its only user, though the part that runs the backup mounted it
   first.
2. **The images.** Neither image holds the project's tests, a settings file
   (`.env`), a secrets file or the code's history (`.git`). The server runs as an
   ordinary user, not as `root`, and its backup tools are of PostgreSQL 16.
3. **The ports.** Only the two local ports were published, both bound to the
   computer itself (`127.0.0.1`): 8480 for the app and 8425 for the mail
   viewer. The database and the server publish none.
4. **Through the proxy.** The health check answered 200 with the database
   reachable. The pages and the health check carried each security header
   once, and the health check was marked never to be stored. The app's files
   came compressed, and a request with an oversized header was refused (431).
   A page's answer carried the rules for what it may load: the two video
   players' addresses, and the camera, microphone and the like switched off
   (section 4). The proxy refused a body over 100 KiB (413) before it reached
   the server — tried with a `POST` and a `PUT` to the upload's address, a
   `PUT` to another of the app's addresses, the upload's address written with
   capitals, and the app's own data (JSON) of just over 100 KiB — but let a
   video upload (a `PUT` to the upload's address) through.
   With the server stopped, the proxy answered `502 Bad Gateway` with an empty
   body, without the security headers and with a line `Server: Caddy`; the
   app's first page, reloaded, showed its general error message with a button
   to try again; the proxy's log held the error line section 4 describes.
   Started again, the server came back healthy.
5. **The production refusal.** The server, started with production settings
   and the example file's placeholder addresses, refused to start and named
   `PUBLIC_BASE_URL`, `SMTP_HOST` and `MAIL_FROM`, and since the videos also
   `VIDEO_DIR`.
6. **The setup command of section 5**, run as written, in development mode:
   one invitation email
   arrived in the mail viewer; its link opened the invitation page; after a
   password was set, the second-step page showed its code; a code was
   confirmed, the ten recovery codes were shown once and marked as saved, and
   the owner landed on the client list. An address invited twice was refused
   the second time, and the database's log then held the error without the
   address.
7. **Installable.** Chromium reported the app installable to a phone's home
   screen, and no service worker was registered.
8. **Backup and restore**, the commands of sections 7 and 9: a backup; the app
   stopped; once, a first start of the database on a throwaway volume with a
   blank password file, which failed, started again by itself and came up
   healthy without the app's accounts, as section 4 describes; the database
   started on a new volume; the backup restored into it, ending with `DO` and
   status 0; the app started again. The session from before the backup was
   refused; the owner signed in again with the password and a code and landed
   on the client list. Docker warned about the old volume until it was
   removed. On 2026-12-17 the backup also held its videos folder, the second
   backup sharing the first one's videos as hard links, and the restore was
   run as section 9 now gives it: refused while the old videos volume held
   videos, and again for a holding folder left behind, which the removal
   command removed; then the videos came back, the same to the byte, and the
   list of exercises without their video was empty. Restored without the
   videos into an empty volume, it listed each uploaded video, and such an
   exercise's page said its video cannot be played. One departure: the new volume's name was given to Docker Compose
   in the shell that ran its commands, not written into `deploy/.env` by
   hand. Docker Compose's own rule is that it reads the shell first; the run
   showed the new volume in use, not the edit of the file.
9. **The other commands of this guide** that can run without a host or a
   domain name, each once as written: the health check and the logs
   (section 4); the setup command's refusals and its usage lines (section 5);
   the server's restart after a changed mail-password file (section 6), not
   the `sudo` command that writes the file; the
   nightly backup's two commands, by hand (section 7); `owner-recovery`, and
   its refusal to change the address of an owner who has set a password
   (section 10); the update commands and the two ways to end a server
   (section 11). They did what this guide says. On 2026-12-17 also: the look
   for the newest backup, the encrypted copy of a dump and of its videos
   folder and their decryption beside the dump (on the developer's own
   folder, without `sudo`), a damaged copy refused, and the check for a
   setting `.env` lacks after an update.
10. **The videos** (2026-12-17). Through the proxy, an uploaded video was
    converted and played; a part of it was sent as asked and marked never to
    be stored. An upload sent slowly, with pauses under a minute, went
    through; one that stopped for over a minute was ended a minute in. One
    that crept along was ended once it was a minute behind 1 KB a second: at
    100 bytes a second after 67 seconds, at 500 after 117; closer to 1 KB a
    second it would last longer (section 4, "A known gap"). Someone not signed
    in who announced a 500 MiB upload was turned away as soon as the first
    byte of it arrived; the rest was never sent, and the server logged no
    upload. (The proxy passes a request on to the server only once its body
    begins.) A video paused for over a minute played on. The server ran with
    the limits section 1 describes — no core files, 256 processes, its memory
    and no swap beyond it — and stopped within a second, also in the middle of
    a conversion, whose exercise then showed its video could not be used.

Not run, because they need a host, administrator rights or a domain name, or
stop a container by its name on a computer with other software in Docker:
sections 1 to 3 and 8, the scheduled backup, the commands that begin with
`sudo`, the encrypted copies on a host, and stopping a hanging host command
(section 5). The check of the exercise library on real phones (section 5) is
yours.

Of the commands added for the videos, these were run on the developer's
computer, without `sudo` and on its own folders in place of `/var/backups` and
`/root`: the encrypted copies, their checks (`ENCRYPTED-OK`, `VERIFIED`), the
decryption and unpacking with their guards, the copy of the videos volume aside
with its checks (`FREE`, `COPIED`, `SAME`), the account lookup of the weekly
check, and the restores with and without the videos. These were not run
anywhere, because they need `sudo` or the host itself: in section 1, switching
off `apport`, the `sysctl` setting, `swapoff`, editing `/etc/fstab`,
`systemctl mask` and `unmask`, and the restart after them; the `sudo` commands
on `/root` and `/var/backups` exactly as written; and the scheduled backup.
A stop of the server that hangs (section 11) could not be made to happen.

What it cannot show, because it ran on a desktop computer and not on a host:

- HTTPS on a real domain name: you see that in section 4, when `curl` answers
  over HTTPS and the browser shows the padlock.
- The owners and rights of files on a Linux host: Docker Desktop handles them
  its own way. You see that in section 2, when `ls -la` shows the secrets'
  rights, and in section 4: a server that cannot read its password file does
  not start, and a database whose first start could not read one says so in
  its log.
- The app running in production mode with your real settings and a real email
  service; only its refusal of the example's placeholders was seen. You see
  that in section 4, when it starts and its health check answers, and in
  section 5, when the invitation arrives in your own mailbox.
- The ports 80 and 443, which the host's file opens to the internet, and the
  firewall beside them: you see those in section 1, with `sudo ufw status` and
  by opening the site from another computer.
- The refusal to send email without encryption on port 587 (section 6): it is
  a rule of production mode, and is first met on the host.
- The copy of the backups you keep off the host (section 7), and a second
  stop signal on a stop that hangs (section 11).
- The two checks of section 1, `core_pattern` and swap: they are about the
  host's own system. (On the developer's computer `core_pattern` began with
  `|`: exactly the case that check is for.)

The record of the run, step by step, is in the project's testing guide,
`.ndf/project/testing.md`, under "Verification recipes", where the check is
marked `proven` with its date.
