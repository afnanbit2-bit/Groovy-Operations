# Attendance Requests rules (19 Dec 2026)
New file = live compact.txt (18 Dec) + one block: attendance_requests (+ helper atrKeys). Nothing else changed (diff: 15 added lines).
Emulator: 37/37 pass (emulator-test-attendance-requests.js; run with firebase emulators:exec --only firestore, RULES_FILE=firestore.rules).
Deploy (project groovy-gatepass), from a scratch folder holding firestore.rules + firebase.json:
  firebase deploy --only firestore:rules --project groovy-gatepass
Rollback: copy ROLLBACK-firestore.rules over firestore.rules, same command.
A rejected deploy (size) leaves the live rules untouched.
