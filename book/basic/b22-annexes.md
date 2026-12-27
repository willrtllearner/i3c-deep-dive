# B22 · Annexes A–F

I3C Basic v1.2 Annexes A–F: what changed in v1.2, the implementation-summary templates,
the communication-format reference, where each SDR error type can occur, the reference
controller FSMs, and the annotated "typical transfer" waveforms. Each worked example is
re-checked here, and one is shown to contain a mistake. (Annex G, the patent licence
agreement, is legal text and out of scope.)

## A Changes to Required Elements

What changed in §4 (required elements) from Basic v1.1.1 to v1.2, grouped by what it means
to an implementer:

**Reorganisation (no behaviour change):**

- All **assigned values** moved to §5 (B14): SETBUSCON context bytes (§5.2), GETCAPS bits
  (§5.4), IBI MDB values (§5.5).
- Every **optional feature** moved into its own §6 subsection (B15–B21): HDR common (6.1),
  HDR-DDR (6.2), ternary (6.3, withheld), HDR-BT (6.4), secondary controller (6.5), timing
  control including SETXTIME/GETXTIME (6.6), multi-lane including MLANE (6.7), monitoring
  (6.8), D2D (6.9), clock stalling (6.10).
- **ENDXFER** details split by user: HDR-DDR → 6.2; ternary → withheld; monitoring → 6.8.
- tSCO details moved into §4.3.11.2 (B13).
- The **HDR Restart Pattern** moved into §6.1 (B15), because only targets supporting an HDR
  mode need it. (Annex A calls it the "HDR Reset Pattern" in two places; it means the
  Restart Pattern.)

**v1.1.1 Errata 01, folded in:**

- No more restrictions on SETMWL/GETMWL values.
- Rules for a Basic target that **started as an I²C target with its spike filter on** (B2).
- **RSTACT direct read default is now 0x80** = "no reset action configured" (B11).

**Behavioural changes and clarifications that matter:**

| Area | Change | Where in this book |
|---|---|---|
| IBI payload | target **must respect MRL** for IBI data, and **must end the payload with T = 0** after the last byte | B7 |
| Group addresses | **resetting a dynamic address also resets all its group addresses** | B2 |
| Hot-Join | passive Hot-Join clarified | B6 |
| **ENTDAA** | changed from **Required to Conditional**, with rules on when a target must support it | B9 |
| MRL/MWL | an unsupported new value is **ignored**; GETMRL/GETMWL return the old one | B9 |
| SETDASA/SETAASA | a target with a DA from these **won't respond to ENTDAA**; the DA can still be changed with RSTDAA or SETNEWDA | B5, B9 |
| GETSTATUS | pending-interrupt indication clarified | B9 |
| **Target Reset** | timing details for the Target Reset Pattern; when it may be sent; **conflict with an incoming IBI**; **RSTACT and the pattern must be in the same SDR frame (no STOP between)**; a table of required and optional resets; **whole-target reset (DB 0x02) not required** and need not be a full chip reset | B11 |
| RSTACT read-back | byte format and **time units** defined for DB 0x81–0x83 (optional for other types), plus how to interpret values from older targets, which had no defined units | B11 |
| Errors | error reset and recovery clarified | B10 |
| Diagrams | tSCO, and timing for the Exit and Restart patterns | B12, B13, B15 |

> **Upgrading a v1.1.1 design.** The items most likely to break a working design:
> RSTACT default 0x80, the same-frame rule for RSTACT + reset pattern, IBI payloads
> honouring MRL with T = 0 at the end, and GRPA being cleared on RSTDAA. This course's RTL
> already follows them (B11 RTL notes; the test suite covers RSTACT and the reset
> pattern).

## B I3C Implementation Summary Templates

Two standard ways to state in a data sheet what a product supports.

### B.1 Full Format

A checklist: product name/number; supported **bus operating voltage(s)** (1.5 V and/or
1.1 V tick-boxes); and a tick-box per optional feature **F001…F0nn** with its name.

### B.2 Concise Format

One line: `Product · I3C Bus Operating Voltage(s) · Optional Feature(s)`. Example form:
*"<Product>: I3C 1.5 V; Optional Features F003, F006, F009"* (HDR-BT, multi-lane, clock
stalling).

> **How to read a data sheet.** A Basic target that says "F001, F009" can be clocked
> into HDR-DDR and tolerates controller stalls; everything else is the required core
> (B1–B14). If **no** F-codes are listed, treat HDR as *tolerate only* (B12).

## C I3C Basic Communication Format Details

Quick-reference frame formats. Notation: white = controller drives, shaded = target drives;
T = parity on writes, end-of-data on reads; "ACK with handoff" vs "without handoff" as in
B3.

### C.1 I3C Basic CCC Transfers

| Transfer | Sequence |
|---|---|
| **Broadcast CCC write** | `S/Sr · 7E/W · ACK · CCC(0x00–0x7F) · T · [data · T]* · Sr/P` |
| **Direct CCC write** | `S/Sr · 7E/W · ACK · CCC(0x80–0xFE) · T · Sr · addr/W · ACK · [data · T]* ·` (repeat `Sr · addr/W …` for more targets) `· Sr 7E… or P` |
| **Direct CCC read** | `… CCC · T · Sr · addr/R · ACK · data · T · [data · T]* ·` (repeat) `· Sr 7E… or P` |

Write data is 0, 1 or n bytes, read data 1 or n bytes, depending on the CCC. The ACK before
write data is **ACK with handoff** (target releases on the rising edge, B3 §4.3.2.3.1); the
ACK before read data is **without handoff** (the target keeps driving).

### C.2 I3C Basic Private Write and Read Transfers

| Transfer | Sequence |
|---|---|
| write, with 7E | `S · 7E/W · ACK · Sr · addr/W · ACK · D1 · T … Dn · T · Sr/P` |
| write, from Sr | `… Sr · addr/W · ACK · D1 · T … · Sr/P` |
| read, with 7E | `S · 7E/W · ACK · Sr · addr/R · ACK · D1 · T … Dn · T · Sr/P` |
| read, from Sr | `… Sr · addr/R · ACK · D1 · T … · Sr/P` |
| write **without 7E** (from S) | `S · addr/W · ACK · D1 · T … · Sr …` |
| read **without 7E** (from S) | `S · addr/R · ACK · D1 · T … · Sr/P` |
| read from Sr **after a private write** | `… Sr · addr/R · ACK · D1 · T … · Sr/P` |

Without 7E the address goes out in **open drain** and can be arbitrated against IBIs and
Hot-Joins (B3 §4.3.2.2). With 7E first, everything after the Sr is push-pull. That's the
throughput vs. predictability trade-off.

### C.3 Legacy I2C Write and Read Transfers on the I3C Basic Bus

The same shapes, but with **I²C ACK/NACK** in place of T:

- write: `… addr/W · ACK · D1 · ACK(target) … Dn · ACK/NACK · Sr/P`
- read: `… addr/R · ACK · D1 · ACK(controller) … Dn · NACK(controller) · Sr/P`

Legacy I²C frames are open drain at I²C speeds (fm/fm+), and the controller must respect
the I²C target's timing.

### C.4 Dynamic Address and Enter HDR

- **ENTDAA:** `S/Sr · 7E/W · ACK · ENTDAA · T`, then repeatedly `Sr · 7E/R · ACK · 64 bits
  (PID · BCR · DCR) · 7-bit DA · PAR · ACK/NACK`, until a `Sr · 7E/R` gets **NACK** → exit
  procedure (B5).
- **ENTHDRx:** `S/Sr · 7E/W · ACK · ENTHDRx · T` → **HDR from the T-bit's falling edge** →
  `command/header · data · CRC*` → Restart → … → Exit Pattern → P. (*Some HDR modes have
  no CRC.)

## D SDR Mode Error Type Origins

Where each SDR error can be detected, laid over the frame formats. (TE = target error,
CE = controller error; definitions in B10.)

### D.1 Error Types in I3C Basic CCC Transfers

| Position | Possible errors |
|---|---|
| `7E/W` header after S/Sr | **TE0** (invalid 7E-like header) |
| CCC byte's T-bit | **TE1** (CCC parity) |
| broadcast write data T-bits | **TE2** (data parity), **TE5** (illegally formatted CCC) |
| direct CCC: `Sr · addr/W` | **TE0** (address corrupted; low detection probability) |
| direct write data | **TE2** |
| direct CCC: the ACK the controller expects | **CE0** (illegal ACK/NACK seen by controller), **TE5** |
| direct read: `Sr · addr/R` | **TE0** (low detection probability) |

### D.2 Error Types in I3C Basic Private Read and Write Transfers

- With 7E: **TE0** at the 7E header; **TE0** at the Sr address (low probability); **TE2** at
  every write-data T-bit.
- Without 7E: **TE0** at the address (low probability); **TE2** on write data.
- Reads have no parity, so **no TE2 on reads**. Read errors are caught by the controller's
  own checks: monitoring, T-bit sense, CE1.

**"Low detection probability"** marks the places where a corrupted address may simply look
like a different valid address. The target can't tell, so it just doesn't respond. That's
why addresses are chosen to have good Hamming separation from 7E (B2).

### D.3 Error Types in Dynamic Address Arbitration

| Position | Possible errors |
|---|---|
| `7E/W` + ENTDAA's T-bit | **TE0**, **TE1** |
| `Sr · 7E/R` (per round) | **TE4** (7E/R corrupted inside ENTDAA) |
| assigned address `DA · PAR` | **TE3** (DA parity) |
| the ACK after the DA | **CE0**, **TE5** |

> **Verification angle.** Annex D is a ready-made **coverage plan**: for every cell
> above, inject that corruption and check the error type (target-side recovery: wait for
> HDR exit (TE0) or STOP (TE4), etc.). This course's test suite injects TE0 (with CE2 recovery) and TE2
> (`test_te0_and_ce2_recovery`, `test_te2_write_parity_error` in `tb/test_system.py`).
> TE1, TE3, TE4, TE5 and CE0 injection are good extensions that follow the same pattern.

## E I3C Basic Controller FSMs

Annex E gives **reference state diagrams** (informative) for the controller. In words:

- **Primary controller FSM (Fig. 181):** Idle (bus free) → START (with arbitration if a
  target pulls SDA) → either **7E/W** (broadcast path: broadcast CCC → TX data, or direct
  CCC → Sr + addressed segments, ENTDAA, ENTHDRx) or a **direct address** (private message
  from S). It returns to Idle on STOP, or loops via Repeated START. Side branches: **I²C
  legacy mode**, **IBI / CRR / Hot-Join requests** detected in arbitration, and **HDR
  modes**.
- **IBI FSM (Fig. 182):** IBI detected in the arbitration → ACK or NACK (stall allowed in
  the ACK phase, B21) → if ACKed and BCR[2] = 1, read the MDB, then more bytes up to MRL until
  T = 0 (or the controller aborts) → continue with Sr or STOP. If NACKed or unwanted:
  **DISEC (DISINT)**, direct or broadcast.
- **DAA FSM (Fig. 183):** three routes: **SETAASA** (broadcast; static → dynamic),
  **SETDASA** (direct to a static address), and **ENTDAA** (Sr 7E/R → read 48-bit PID + BCR
  + DCR → assign DA + parity → ACK, or NACK → retry once → abort on a second NACK; a NACK of
  7E/R means done).
- **Hot-Join FSM (Fig. 184):** a 0x02/W header wins arbitration → controller ACKs (then
  ENTDAA, or does other work first) or NACKs (rejected for now; the target retries later) →
  optional **DISEC (DISHJ)**.
- **Controller Role Request FSM (Fig. 185):** the secondary's address/R arbitration →
  ACK → (optional MDB) → the active controller prepares (B18) → **GETACCCR** → handoff, or
  NACK/cancel.
- **Regaining bus ownership (Fig. 186):** after a handoff, the **former controller
  monitors**. If the new one doesn't take the bus (SDA pulled low but SCL not pulled low
  in time), the old one runs **CE3 recovery** and becomes active again (B10, B18).
- **HDR-DDR FSM (Fig. 187):** ENTHDR0 → command word (with its preamble) → write path (write
  data preamble 0 → TX data → more? → TX CRC) or read path (read data preamble → RX data →
  continue or abort → CRC) → **Restart** (next command) or **Exit** → STOP.
- **Legacy I²C controller FSM (Fig. 188):** for reference only: address + RnW → data with
  ACK/NACK per byte → STOP.

> **Compare with the course RTL.** `rtl/i3c_ctrl.sv` implements the primary-controller,
> IBI, Hot-Join and DAA FSMs above (states such as `TSTART`, `DAA_*`, `RESUME`, `EXIT`,
> `RSTPAT`). Reading Fig. 181–184 next to that code is a good review exercise: map each
> diagram state to an RTL state or sub-state.

## F Typical I3C Basic Protocol Communications

Annotated real waveforms. They're worth decoding yourself bit by bit; here's what each
shows, with the numbers re-checked.

### F.1 Typical SDR Private Read

`S · 7E/W · ACK(all) · Sr · 0x2B/R · ACK · 0x4A · T=1 · …`

- 7E = `1111110`, 0x2B = `0101011`.
- After the ACK the controller releases SDA and the target drives 0x4A MSB first.
- **T = 1:** the target drives SDA high until SCL rises, then releases. The controller's
  weak pull-up holds it high (the "slight dip" seen on the scope) = **"carry on"**, or the
  controller pulls SDA low **while SCL is high** = Repeated START = "I'm taking over".
- Legacy I²C devices ignore all this because **SCL high < 50 ns** is swallowed by their
  spike filter.

### F.2 Typical Direct CCC in SDR Mode

`S · 7E/W · ACK · GETPID(0x8D) · T=1 · Sr · 0x2B/R · ACK · 6 PID bytes … · Sr`

- 0x8D = `10001101` has **4 ones**, so the odd-parity T-bit = **1** ✓.
- If the target NACKs, it won't comply (here: an error).

### F.3 Typical Broadcast CCC in SDR Mode

`S · 7E/W · ACK · SETMRL(0x0A) · T=1 · 0x00 · T · 0x2B · T · Sr`

- Sets MRL = **43 bytes** (0x002B), **MSB first**, MSb first within each byte.
- 0x0A = `00001010`: 2 ones → T = **1** ✓. 0x00 → T = 1; 0x2B (`00101011`, 4 ones) → T = 1.
- (SETMRL's optional third byte, the IBI payload size, is omitted, so this is the 2-byte
  form.)

### F.4 Typical HDR-DDR Read

`S · 7E/W · ACK · ENTHDR0(0x20) · T=0` → HDR-DDR: `command · data · CRC · Restart ·
command · data · CRC · Exit · P`.

- 0x20 has 1 one → T = **0** ✓. The bus is in HDR-DDR from that T-bit's falling edge.
- The figure's sample word is printed as **"preamble 01 + 0x852B + parity 01"**.

> **Errata: check it yourself.** Decode 0x852B as a command word (B16 §6.2.3.3):
> R/W = 1, code 0x05, **address field 0x15** (not 0x2B), parity-adjust bit 1. The parity
> rules give **PA1 = 0, PA0 = 0**, not the printed `01`. A command word must always have
> PA0 = 1, so 0x852B can't be a valid command word. A read with command 0x05 to address
> **0x2B** encodes as **0x8557** (padj = 1), giving PA1 = 0, PA0 = 1 ✓. The figure
> apparently placed 0x2B in the low byte without shifting it into bits [7:1]. Use 0x8557
> as your golden vector, not the figure.

### F.5 Typical HDR-BT Read

`S · 7E/W · ACK · ENTHDR3(0x23) · T=0` → HDR-BT single lane (Coding 0) header: `Address+RnW
· Cmd0 · Cmd1–3 · Control · Transition` → the target ACKs in the Transition byte → data
blocks (target may drive SCL if supported) → CRC block → Restart/Exit.

- 0x23 = `00100011`, 3 ones → T = **0** ✓.
- **Address+RnW = 0x57** = (0x2B << 1) | 1 ✓. It's sent **LSB first**, so on the wire it's
  `1110 1010`, exactly as the figure prints it. Bit 0 (RnW = 1) goes out first, which is
  why the controller must set up SDA for a read before C1 (B17 §6.4.3).
- **Cmd0 = 0x85** → on the wire `1010 0001` (LSB first) ✓.

> These five waveforms are worth reproducing in this course's simulator: F.1–F.3 are
> SDR transfers the labs already generate (compare your VCD against the figure); F.4 and
> F.5 make good HDR encoder unit tests using the vectors above.

## Check yourself

1. Which two v1.2 changes in Annex A would make a v1.1.1 RSTACT implementation fail
   compliance?
2. In D.2, why is there no TE2 for private reads?
3. Decode the first 8 SDA samples of F.5's header and confirm the target address.
4. Why does F.1's "slight dip" appear on SDA after a T = 1 bit?
