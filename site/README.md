Static identity site for AnchorLimit: `index.html`, `privacy.html`, `terms.html`, each self-contained (inline CSS, no external scripts or fonts).
Served at https://anchorlimit.100-49-174-38.sslip.io from `/srv/anchorlimit-site` on the host, next to `icon.png`.
`/anchorlimit.apk` is a redirect configured on the host, not a file here.
The wallet shows this site as the app's identity, and the dApp Store needs the live `/privacy.html` and `/terms.html` URLs.
Deploy: `scp -i ~/.ssh/hackathon_host site/*.html ubuntu@100.49.174.38:/tmp/ && ssh -i ~/.ssh/hackathon_host ubuntu@100.49.174.38 'sudo install -m 644 /tmp/index.html /tmp/privacy.html /tmp/terms.html /srv/anchorlimit-site/'`
