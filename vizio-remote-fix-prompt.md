# Fix the Vizio TV Remote on This Mac Mini

The Vizio TV remote I set up on this Mac Mini has stopped working. Identify the root cause and fix it. Work methodically, show the evidence behind each conclusion, and do not guess.

## Context

- The remote controls a Vizio SmartCast TV over my home network from this Mac Mini. It may be a script, a small web app, a Shortcut, a menu bar app, or a Python tool (for example pyvizio). I don't remember exactly how it was built or where it lives.
- Symptom: the remote no longer controls the TV. I don't have an error message to give you, so you need to reproduce the failure yourself.

## Step 1: Find the remote

- Search my home folder for the code, config, and launcher. Check `~/Projects`, `~/Documents`, `~/Desktop`, `~/scripts`, `~/bin`, `~/.config`, `~/Library/LaunchAgents`, `~/Library/Application Support`, and `crontab -l`. Search for terms like "vizio", "smartcast", "pyvizio", "7345", "9000", and "auth_token".
- Report what you found: file paths, how it is launched, the language and dependencies, and where the TV IP, port, and auth token are stored.
- If you find more than one candidate, list them and ask me which one before going further.

## Step 2: Reproduce

- Run the remote the way it is normally run and capture the exact error or log output.
- If it runs as a background service, check its status and logs (`launchctl list | grep -i vizio`, plus any log files it writes).

## Step 3: Diagnose

Check each item and report pass or fail with evidence.

1. **TV IP changed.** Find the TV's current IP (`arp -a`, `dns-sd -B _viziocast._tcp`, or a scan of the local subnet for ports 7345 and 9000) and compare it with the IP in the config.
2. **Port.** Vizio firmware has used both 7345 and 9000. Test both:
   ```
   curl -k -m 5 https://<TV_IP>:7345/state/device/power_mode
   curl -k -m 5 https://<TV_IP>:9000/state/device/power_mode
   ```
3. **Auth token.** If the TV responds but rejects the request, the pairing token was probably invalidated by a firmware update or a TV reset. Confirm this before re-pairing.
4. **TV standby.** If the TV is unreachable only when it is off, check whether the code expects the TV to stay on the network in standby. Tell me which TV power setting to change. Do not try to change TV settings yourself.
5. **macOS Local Network permission.** Recent macOS versions can block Terminal, Python, or an app from reaching local devices. Tell me whether anything under System Settings > Privacy & Security > Local Network needs to be turned on.
6. **Environment.** Check for a changed Python or Node version, a broken virtualenv, or missing packages after a macOS or Homebrew update. Confirm the dependencies import and run.
7. **Network.** Confirm the Mac Mini and the TV are on the same subnet and that no VPN or firewall is interfering.

If your sandbox blocks local network access or reading files outside the working directory, stop and tell me exactly what to approve or which command to run myself. Do not treat a sandbox block as a diagnosis.

## Step 4: Fix

- Apply the smallest fix that resolves the actual root cause.
- If re-pairing is needed, walk me through it step by step. It requires the PIN shown on the TV screen, which I will read to you. Never guess the PIN.
- If the TV's IP keeps changing, recommend a DHCP reservation on my router, or propose updating the code to discover the TV automatically. Ask me before restructuring any code.
- Before editing any file, make a timestamped backup copy (for example `file.bak-YYYYMMDD-HHMM`). Do not delete anything.

## Guardrails

- Do not factory reset the TV, change TV settings, or change router settings. Tell me what to change instead.
- Do not use sudo or install system-wide software without asking me first.
- Do not print the full auth token. Show the first 4 characters only.
- If the code is in a git repo, commit the fix with a clear message. Do not push without asking.

## Acceptance criteria

- Power on and off, volume up and down, mute, and input change all work from the remote, tested live while I watch the TV.
- If it runs as a background service, it still works after the service restarts, and ideally after a reboot.

## Deliverable

A short summary covering:

1. Root cause
2. What you changed, including file paths and backups
3. Test results for each command
4. Anything I need to do manually, such as a router reservation or a macOS permission
