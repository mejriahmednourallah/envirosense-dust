# EnviroSense-Dust — live demo script

**Live:** https://envirosense-dust-twin.vercel.app/
**Length:** 6–8 minutes (4 scenarios, 90 s each, plus a 30 s opener)
**Rule for the presenter:** never narrate a number you have not read on the screen. The panel is
the source of truth; if it says NORMAL, say NORMAL.

---

## 0 · Opener (30 s) — the plant, before anything happens

1. Open the URL. The cutaway loads: two CNC machines, the lathe, the warehouse with racking, the
   window **W1**, the console desk, and eight sensors over the floor with coloured coverage discs.
2. Point at the header: `SIMULATED TWIN · NOT A MEASUREMENT`. Say: *"this is a twin, not a gadget —
   every number comes from a physical model of this building, and the panels are labelled."*
3. Click **overview**, then drag once to orbit so the audience sees it is real 3D, not a video.

**What to say:** "Three rooms, one window, one extractor, eight dust nodes. The twin solves a mass
balance for PM2.5 and a thermal balance for each room, at one-minute resolution, and classifies what
is happening in eight states."

---

## 1 · Scenario 3 — storm outside, window opens (90 s)

**Why this one first:** it is the clean, unambiguous case and it shows the whole loop.

1. In the control deck set **scenario → 3 · storm outside, W1 opens**.
2. Set speed **60×**. At **09:20** outdoor dust jumps to ~90 µg/m³.
3. Watch: the header turns **OUTDOOR HIGH**, the room stays clean, the outdoor line on the chart
   climbs and the indoor line stays flat. Say: *"the building is doing its job — the envelope is
   holding."*
4. At **09:30** W1 opens by itself. The sash slides, the sash LED turns red, and the atelier's
   coverage disc goes red. The header flips to **INGRESS OPEN** and the alert card appears.
5. Read the card out loud: indoor vs outdoor, the baseline pair, `W1 open · fan 0 % · 2.9 ACH`.
6. Click **Start extractor**. The fan spins up, the duct glows, ventilation jumps to ~7 ACH, and
   the card turns green: `✓ confirmed — extractor at 100 %`.
7. Leave it running; the indoor line bends down and the state walks to **RECOVERY**.

**The line to land:** "It didn't guess. Opening open, indoor rising, outdoor above baseline,
data trusted — five conditions, all five visible in the panel."

---

## 2 · Scenario 4 — a machine starts indoors (60 s)

**Why:** it is the case that fools naive systems — dust appears with clean air outside.

1. **scenario → 4 · machine starts indoors**, speed **60×**.
2. At **09:20** CNC P2 starts. The arm swings and the lathe carriage slides — say *"that is the
   source, physically, in front of you"*.
3. Indoor dust climbs to ~29 µg/m³ while outdoor stays at ~11. The state becomes **INDOOR SOURCE**,
   not ingress. Point at the evidence list: *outdoor PM above its baseline* is **not** ticked.
4. Click **Stop machines**. The arm stops, the state decays through **RECOVERY** to **NORMAL**.

**The line to land:** "Same dust, opposite conclusion, because it compares the room against the
outdoor maximum rather than against a fixed threshold."

---

## 3 · Scenario 6 — window open, clean air (45 s)

**Why:** the false-positive test. It proves the system is not just reacting to movement.

1. **scenario → 6 · window open, clean air**, speed **60×**.
2. W1 is open from **09:10** and stays open. ACH rises to ~1.2, the room stays at 7 µg/m³.
3. State stays **NORMAL**. No alert card, no alarm.
4. Click the **temperature** tab above the chart. The indoor and outdoor temperature lines separate
   and then converge as the open window pulls the room toward outside air.

**The line to land:** "An open window on a clean day is not an event. It has to be able to say no."

---

## 4 · Scenario 9 — humid air at 94 % RH (60 s)

**Why:** the honest-failure case. Damp air inflates optical sensors; a system that ignores this
cries wolf every foggy morning.

1. **scenario → 9 · humid air, 94 % RH**, speed **60×**.
2. At **09:25** W1 opens, at **09:30** the outdoor RH is forced to 94 %.
3. The state becomes **DATA FAULT**, not ingress — say *"it refuses to classify rather than
   mislead."*
4. Point at the trust panel: quality **UNTRUSTED**, the `rh-high` flag listed.

**The line to land:** "A measurement you cannot trust is not a measurement. The detector suspends
itself instead of inventing a conclusion."

---

## 5 · Closer (30 s) — the supervisor mode and the comfort loop

1. Press **Dashboard** (top right). The 3D sheet disappears, the panel fills the window, and the
   bar shows *supervisor view — buttons act on the live plant*. Say: *"this is what the person on
   shift sees."*
2. Press **◧ show 3D** or **Esc** to come back — no trap.
3. Optional 15 s flourish: set speed **60×**, press **auto: off** to turn it **on**, and let it
   handle the next event by itself; the timeline logs each decision with its reason
   (`auto · close W1 — dust coming in`).

**Closing line:** "Physics, a detector that knows its own uncertainty, and an operator console:
the same numbers in the room, on the wall and in the panel."

---

## Numbers to have ready (all read from the panel, not memorised)

| quantity | value | where |
|---|---|---|
| closed-room dust steady state | ~4.8 µg/m³ | tiles, indoor |
| extractor at 100 % | ~7 ACH, τ ≈ 17 min | alert card |
| window open | ~2.9–3.8 ACH | alert card |
| storm intensity (S3/S8) | 80–110 µg/m³ outdoor | tiles |
| comfort band | 17–26 °C, 30–65 % RH | comfort card |
| classification states | 8 | legend, bottom left |

## If something goes wrong on stage

- **Page still on "loading plant…"** — the plant is 28 MB; give it 15–20 s on conference Wi-Fi,
  and start the demo from the already-loaded tab.
- **Panel shows `gateway —`** — that is the MQTT backend, which is not deployed with the static
  site. The simulation and every button still work; say *"the broker runs locally in the
  prototype"* and move on.
- **Nothing moves** — check the clock is advancing and the speed button is not on **pause**.
