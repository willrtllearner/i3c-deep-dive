# H9 · Standby Controller mode and Dead Bus Recovery

MIPI I3C HCI v1.2 §6.17–§6.18 (both new and optional in v1.2). How an HCI controller
becomes a **secondary controller**: its minimum features, the Controller Role FSM, the four
initialisation options, handing the role away (GETACCCR via a special command) and taking
it back (priming, readiness gates, deep-sleep reporting), what it answers autonomously as
a target, how it captures DEFTGTS/DEFGRPA, simple CRRs, and the Dead Bus Recovery
mechanism. This is the host-side counterpart of B18.

> **Name variants you'll meet.** The spec uses both **AC_FSM_OP_SELECT** and
> **ACR_FSM_OP_SELECT** for the same STBY_CR_CONTROL field, **ACR_HANDOFF_ERR_M3_STAT** and
> **…_CE3_STAT** for the same interrupt, and "STBY_CUR_STATUS" for STBY_CR_STATUS. This
> chapter uses ACR_FSM_OP_SELECT, ACR_HANDOFF_ERR_M3_STAT and STBY_CR_STATUS; check
> your controller's register header.

## 6.17 Standby Controller Mode

**Standby Controller mode** = acting as a **target with secondary-controller abilities**, with
the ability to move between that and **Active Controller mode**. In standby, the controller
handles CCCs (§6.17.3.1) like a **limited-function I3C target**.

**Minimum requirements** (on top of everything for Active Controller mode). An implementation
with just these is a **Minimal Standby Controller**: it can pass the role away and receive it
back.

- the **Standby Controller Mode extended capability (ID 0x12)** with its mandatory registers
  (H10 §7.7.11);
- **minimal Secondary Controller Logic**:
  - the I3C **minimum bus management procedures** (B18 §6.5.3.3.2);
  - **standby interrupt logic**;
  - **autonomous responses to the CCCs a secondary must handle** (§6.17.3.1.1);
- a **Controller Role FSM** with:
  - **pre-handoff readiness checks** in active mode (prerequisites met, no other commands that
    could interfere);
  - the **special Internal Control command (MIPI_CMD = 0x7)** that sends **GETACCCR** and runs
    the handoff (H11 §8.4.2.7);
  - the **active → standby** transition (bus logic idle, secondary logic active, after a
    successful handoff);
  - **pre-acceptance checks** in standby (the latest bus configuration from the active
    controller received and handled by software, §6.17.4);
  - the **standby → active** transition;
  - **CE3 checking** after a handoff (the new controller really took over).

**Optional extras:**

- **initialising as a secondary**: bus-connection logic as a target with secondary abilities;
  receiving a dynamic address by at least one method; **if ENTDAA is supported, it must also
  generate a Hot-Join** when the driver says "join"; receiving **DEFTGTS/DEFGRPA**;
- **more secondary logic**: bus configuration procedures (B18 §6.5.3.3.3), other secondary
  capabilities;
- **more autonomous CCCs**, including vendor extensions (§6.17.3.1.2);
- anything else the implementer adds.

**Architecture** (Fig. 33): the Fig. 3 controller plus **Secondary Controller Logic** (DAA
handler, CCC response, IBI/CRR monitor), the **Controller Role FSM**, and the standby registers.
In standby, the **Bus Controller Logic is inactive** and the secondary logic talks to the bus.

**Starting roles:**

- configured as **Primary** → starts in **Active Controller mode** and initialises the bus;
- configured as **Secondary** → starts in **Standby** as a target that reports itself
  **controller-capable** (BCR). It may request the role (CRR) and, if granted, becomes active.

**Extra active-mode duties:**

- a controller that became active from secondary may **pass the role on again** with GETACCCR;
- if a handoff's recipient **doesn't assert the role in time (CE3)**, the controller **takes the
  role back** and is active again.

**Controller Role FSM and its fields:**

- **PRESENT_STATE.AC_CURRENT_OWN** (also in STBY_CR_STATUS): 1 = this controller is active and
  drives SCL.
- **STBY_CR_CONTROL.ACR_FSM_OP_SELECT**: the **"desired direction" vector**.
  - **In standby:** 1 = ready to accept the role; 0 = stay secondary.
  - **In active:** 0 = allow the special command that passes the role away.
- With **Dead Bus Recovery** in use (§6.18), these fields are set **by the mechanism**: the driver
  shouldn't write them. Without DBR, the driver picks the starting role (the rest of this section
  assumes that).

**Two reference FSMs:**

- **Fig. 34, minimal:** starts **active only**. After passing the role it is **always primed** to
  accept it back (**PRIME_ACCEPT_GETACCCR** strapped or fused to 1). On CE3 it **returns to
  active automatically**.
- **Fig. 35, full:** can start **active or standby**. Priming after a handoff follows
  **PRIME_ACCEPT_GETACCCR** as programmed.

```
     ┌──────── Active Ctrlr ◄──────────── (accept GETACCCR, then STOP) ──────┐
     │  ACR_FSM_OP_SELECT←0 → "transition to standby"                         │
     │  special CmdDesc (GETACCCR) ─► ACK+DA+parity OK ─► STOP ─► Standby ────┤
     │          │ fail (NACK/parity/DA) → stay Active (ERR_FAIL)              │
     │          └ CE3 after handoff → back to Active (ERR_M3)                 │
     └────────────────────────────────────────────────────────────────────────┘
       Standby: PRIMED = ACR_FSM_OP_SELECT=1 ∧ DA valid ∧ BUS_ENABLE ∧ no pending DEFTGTS/DEFGRPA
                ∧ (if TTI) no pending writes
```

### 6.17.1 Configuration and Modes of Operation

The driver configures the Bus Controller Logic and the Secondary Controller Logic in the right
**order**. **The order of enabling decides the initial role.**

| Option | Use | Steps | Starts in | Transitions |
|---|---|---|---|---|
| **1** Primary only | no handoff | init and enable only the bus logic (**BUS_ENABLE = 1**) | active | none |
| **2** Primary with handoff | the usual SoC host | init both (§6.17.1.2) → **BUS_ENABLE = 1** → **ACR_FSM_OP_SELECT = 1** → **STBY_CR_ENABLE_INIT = 01** | active (secondary logic on standby) | active → standby via the pre-handoff steps + special command |
| **3** Secondary | joins someone else's bus | init both (§6.17.1.3) → **ACR_FSM_OP_SELECT = 0** → **STBY_CR_ENABLE_INIT = 10 or 11** → then BUS_ENABLE | standby (bus logic on standby; secondary ready for DAA) | standby → active once it **has a dynamic address** and is **primed** |
| **4** Role detection | unknown bus state | init both, **don't** touch BUS_ENABLE or the standby fields; configure and trigger **Dead Bus Recovery** (§6.18) | whatever DBR decides | – |

- From Option 1, enabling the secondary logic later = Option 2.
- **Before** the secondary logic is enabled, ACR_FSM_OP_SELECT is the **initial-role vector**
  (read together with the enable order). **After**, it requests **role transitions** (§6.17.2,
  §6.17.4).

#### 6.17.1.1 Secondary Controller Initialization

On top of §6.1, through the **Standby Controller extended capability** (H10 §7.7.11):

1. **Evaluate the capability:**
   - **I3C Target Transaction Interface (TTI)** support? If so, configure it (vendor extended
     capability) and enable it with **TARGET_XACT_ENABLE**;
   - which **DAA methods** are supported (**STBY_CR_CAPABILITIES**);
   - which other CCCs need configuration (standby registers or vendor capabilities).
2. Set **BCR and DCR** in **STBY_CR_DEVICE_CHAR**.
3. (Optional) Set the **PID** (STBY_CR_DEVICE_CHAR + **STBY_CR_DEVICE_PID_LO**): needed for
   **ENTDAA**, or if GETPID will be used.
4. Configure the **autonomous CCC responses** (§6.17.3.1).
5. Enable standby interrupts (**STBY_CR_INTR_SIGNAL_ENABLE**).

Some steps can be done later depending on the role. Then set **STBY_CR_ENABLE_INIT** to enable
the secondary logic (value plus order → initial role).

#### 6.17.1.2 Configuration in Active Controller Mode

For Option 2:

- do §6.1.1, then §6.17.1.1;
- give the controller its own **dynamic address** in **CONTROLLER_DEVICE_ADDR** (H10 §7.4.3);
- **don't** program a static address in STBY_CR_DEVICE_ADDR (the driver assigns its own DA). But
  after a handoff someone else may change or reset that DA, so **enable at least one standby DAA
  method, preferably ENTDAA**;
- then: start in active mode → **ACR_FSM_OP_SELECT = 1** → **STBY_CR_ENABLE_INIT = 01**.

The bus logic was enabled first and the vector says 1, so it **starts active**. The secondary
logic **waits in standby** (not in the transitional state) until the driver enters the
transitional state and issues the GETACCCR command. **Only after a successful handoff does the
secondary logic become active.**

#### 6.17.1.3 Initialization and Dynamic Address Assignment in Standby Controller Mode

For Option 3 (joining as a secondary):

1. §6.1.1 steps 1–10, **stopping before BUS_ENABLE**;
2. §6.17.1.1;
3. enable **at least one DAA method** in STBY_CR_CONTROL. For SETDASA/SETAASA, also program
   **STBY_CR_DEVICE_ADDR.STATIC_ADDR** + **STATIC_ADDR_VALID = 1** (and the primary must know
   that static address by some other means: **HCI doesn't define how**);
4. **ACR_FSM_OP_SELECT = 0**;
5. enable the secondary logic with **STBY_CR_ENABLE_INIT**:
   - **11 = enable and send a Hot-Join.** This requires **DAA_ENTDAA_SUPPORT = 1** and
     **DAA_ENTDAA_ENABLE = 1**, and **no DA assigned** (DYNAMIC_ADDR_VALID = 0). It reads back 11
     until the first HJ is sent (ACKed or NACKed), then **10**, and **STBY_CR_STATUS.HJ_REQ_STATUS
     = 1**. DAA may come later: watch for **STBY_CR_DYN_ADDR_STAT**;
   - **10 = enable and wait passively** for DAA by any supported and enabled method;
6. **then** enable the bus logic (§6.1.1 step 11 onward).

BUS_ENABLE was 0 and the vector 0 when the secondary logic was enabled, so it **starts in
standby**. **If the bus logic is never enabled, the controller can't accept the role, and must
not let the secondary logic be primed.**

After that:

- wait for **STBY_CR_DYN_ADDR_STAT** (address assigned);
- later **SETNEWDA / RSTDAA** from the active controller show up in
  **STBY_CR_DEVICE_ADDR.DYNAMIC_ADDR** / **DYNAMIC_ADDR_VALID** (0 after RSTDAA), each possibly
  raising STBY_CR_DYN_ADDR_STAT. This also applies to a former primary that has handed the role
  away.
- **Many standby configuration fields are write-protected while STBY_CR_ENABLE_INIT ≠ 0**: changing
  them would surprise the active controller (and might break a private contract).

### 6.17.2 Transition from Active Controller Mode to Standby Controller Mode

The high-level procedure:

1. prepare the **bus** for handoff (B18 §6.5.3.1);
2. prepare the **controller** (§6.17.2.1);
3. queue the **special command** (Internal Control, MIPI_CMD = 0x7, only valid in the
   transitional state): it sends **GETACCCR** and runs the handoff (H11 §8.4.2.7);
4. **stay ready to take the role back** if **CE3** triggers an automatic return, or if the new
   active controller later sends GETACCCR (and the secondary logic is primed, §6.17.4).

- **CRRs** are accepted when the requester's DAT **CRR_REJECT** is clear. **The controller never
  starts the handoff on its own after a CRR**: that's the driver's decision. The driver may also
  hand off without any CRR.
- **DEFTGTS (and DEFGRPA) before handing off:** if the bus configuration has changed since it was
  last announced, **announcing it is mandatory**, and the driver must **verify** the recipient has
  processed it and is ready. **Software assembles the DEFTGTS payload** (including an entry for
  **the active controller itself**: its DA, DCR, BCR, and 7E as its "static address"). **The
  controller won't generate DEFTGTS automatically.**

#### 6.17.2.1 Preparing the Host Controller for Controller Role Handoff

Before entering the transitional state, the driver **shall**:

- **drain or clear** all queues and rings (or finish queued commands while blocking new ones);
- **disable IBIs, CRRs and Hot-Joins** from every device **except the chosen secondary**;
- do any other bus preparation (B18 §6.5.3.1).

The controller **checks these pre-handoff conditions**:

1. the secondary logic is configured (§6.17.1.2), so **STBY_CR_ENABLE_INIT ≠ 0**;
2. a **valid dynamic address** in **CONTROLLER_DEVICE_ADDR** (**DYNAMIC_ADDR_VALID = 1**), which
   becomes its address once it's a secondary, and which should already have been announced by
   DEFTGTS;
3. the **active command queue/ring is otherwise empty**, and the others are drained, quiesced or
   disabled:
   - **DMA:** only **one** bundle ENABLED + RUNNING; consume pending responses;
   - **PIO:** empty the command queue; consume responses and RX data;
   - **Scheduled Commands disabled**; any other implementer feature that could interrupt
     disabled.

Then the driver writes **ACR_FSM_OP_SELECT = 0** = **transitional state**: **only the GETACCCR
special command is accepted**. **If conditions aren't met, the controller may refuse the write**:
the driver should read it back, and **1** means "not ready".

#### 6.17.2.2 Sending the GETACCCR CCC and Initiating the Controller Role Handoff

The driver builds the Internal Control command (§8.4.2.7, with the **recipient's dynamic
address**) and queues it: **PIO** → the command port; **DMA** → a Transfer Descriptor in the
remaining running bundle.

| Situation | Result |
|---|---|
| special command **outside** the transitional state | rejected: **ERR_STATUS 0xA (NOT_SUPPORTED)** |
| **any other command inside** the transitional state | rejected: **0x8** (named "HC_TERMINATED" in this table, "HC_ABORTED" elsewhere); **leaves** the transitional state (ACR_FSM_OP_SELECT → 1) |
| special command with **bad format** | rejected; **ACR_FSM_OP_SELECT reverts to 1** (set it to 0 again before retrying). (Rejection for unmet conditions does **not** revert it.) |

On acceptance the controller **latches PRIME_ACCEPT_GETACCCR**:

| Latched value | After a successful transition |
|---|---|
| **0** | **not primed**; interrupt **ACR_HANDOFF_OK_REMAIN_STAT**. The driver may write ACR_FSM_OP_SELECT = 1 later to prime. |
| **1** | **primed** to accept GETACCCR from the new active controller (effective only if no CE3 cancels the transition); interrupt **ACR_HANDOFF_OK_PRIMED_STAT**; **ACR_FSM_OP_SELECT reads 1**, as if the driver had written it; the driver may revoke (write 0) if writable |

Then the bus logic sends **GETACCCR** to that address and monitors the result:

| Bus result | Action | ERR_STATUS |
|---|---|---|
| **no ACK** of the address (I3C Fig. 63 "not accepted") | cancel: **Sr + 7E …** | **0x5 NACK** |
| ACK, **correct address, wrong parity** (Fig. 64 "incorrect cancel") | cancel: Sr + 7E … | **0xC GETACCCR_PARITY** |
| ACK, **wrong address** (e.g. SDA interference) | cancel: Sr + 7E … | **0xD GETACCCR_DYNADDR** |
| ACK, **correct address and parity** (Fig. 62 "accepted") | **STOP**, then the **handoff procedure** (B18 §6.5.3.2) + **CE3 test** | **0x0 SUCCESS** |

- **Success:** reading that response is **the driver's last action in active mode**. After the
  STOP the bus logic **stops driving SCL**, and the secondary logic waits for requests or the new
  controller's activity.
- **Failure:** ACR_FSM_OP_SELECT **stays 0** (still transitional, so the driver can retry), or the
  driver writes **1** to go back to normal commands. An interrupt reports the failure.

**Handoff interrupts** (Table 9, STBY_CR_INTR_STATUS):

| Interrupt | Meaning |
|---|---|
| **ACR_HANDOFF_OK_REMAIN_STAT** | handoff initially OK; now standby (if no CE3 follows); **not primed** |
| **ACR_HANDOFF_OK_PRIMED_STAT** | handoff initially OK; now standby (if no CE3); **primed** to accept the role back |
| **ACR_HANDOFF_ERR_FAIL_STAT** | handoff **failed**; still active; see ERR_STATUS |
| **ACR_HANDOFF_ERR_M3_STAT** | handoff was OK but **CE3** followed; **automatically active again** |

- A quick round trip (handed off and then handed back) shows **one event from Table 9 and one from
  Table 10**, possibly in **one read**, with no visible change in AC_CURRENT_OWN.
- **OK_REMAIN + ERR_M3** or **OK_PRIMED + ERR_M3** = the new controller **never asserted the role**
  (or didn't answer a START request) → treat as an error. **The special command's response still
  says 0x0**: it only reports the initial handoff.
- **AC_CURRENT_OWN → 0** is a hint; **the interrupts are definitive**.
- After **ERR_FAIL**, the controller is still active and transitional. (The text says
  AC_CURRENT_OWN "would read 1'b0" here, which contradicts "still active". Expect **1**, and trust
  the interrupt.)
- After **ERR_M3**: active again, **AC_CURRENT_OWN = 1**. Run error recovery and optionally retry.
- **To send anything other than GETACCCR, or to cancel the transition: write ACR_FSM_OP_SELECT = 1**
  (read it back to check). After that, the special command is not allowed.

Flow (Fig. 36): set the vector to 0 → queue the special command → readiness checks → GETACCCR →
ACK, address and parity OK → STOP → stop driving SCL → standby → interrupt OK_xx → AC_CURRENT_OWN =
0 → read the response. Then **monitor for CE3**: if the new controller doesn't drive SCL within
**100 µs** and doesn't respond to SDA being pulled low (the figure says "100 ms", while I3C's CE3
rule is 100 µs), **return to active** and raise **ERR_M3/CE3**, AC_CURRENT_OWN = 1.

### 6.17.3 Operation in Standby Controller Mode

**Required in standby:** **receiving the role** (subject to §6.17.4) and **autonomously servicing
certain CCCs** (§6.17.3.1). That's all a Minimal Standby Controller needs.

**Optional:** generic read/write target transactions through an **I3C Target Transaction
Interface** (including CCCs the secondary logic doesn't handle natively), and **sending CRRs**
(§6.17.3.3).

These are active whenever **STBY_CR_ENABLE_INIT ≠ 0** and the controller was initialised as a
secondary, or was a primary that handed the role away.

**The TTI:**

- advertised by **TARGET_XACT_SUPPORT**, enabled by **TARGET_XACT_ENABLE**;
- **not defined by HCI v1.2**: vendor-defined, through vendor extended capabilities;
- can only be enabled or disabled while **STBY_CR_ENABLE_INIT = 00**;
- **autonomous CCC servicing doesn't depend on it.**

#### 6.17.3.1 Servicing CCCs Autonomously

The secondary logic **autonomously services** certain broadcast CCCs and certain direct CCCs to
its DA (receiving data and auto-responding), configured through the standby registers. The
implementer picks the set; **the minimum of §6.17.3.1.1 is mandatory**. Extra CCCs come from
**extensions** (§6.17.3.1.2) or the **TTI** (§6.17.3.1.3).

**Direct CCCs:** it tracks the CCC modality and answers only CCCs it supports (natively, by
extension, or through the TTI). **Unsupported → no ACK of its address** (passive NACK). If the TTI
is on, the CCC is passed to it; otherwise **CCC_UNHANDLED_NACK_STAT** is raised.

**Broadcast CCCs:** it captures and acts only on the ones it supports. Others go to the TTI if
enabled, **otherwise they're silently discarded**.

**RSTDAA special case:** if the secondary logic **doesn't support RSTDAA** (because it supports no
DAA method), receiving RSTDAA is a **fatal error**: **CCC_FATAL_RSTDAA_ERR_STAT**, and the driver
must intervene. (Typical of controllers designed for Options 1 and 2 only.) **Most implementations
should support RSTDAA.**

##### 6.17.3.1.1 CCCs Serviced by Standard Secondary Controller Logic

| Required | Notes |
|---|---|
| **GETACCCR** | acceptance depends on **ACR_FSM_OP_SELECT** and the readiness logic (§6.17.4) |
| **GETSTATUS** format 1, and format 2 with **PRECR (0x91)** | a minimal implementation either has no configuration register (fixed sensible values in mandatory fields), or a vendor register for custom values |
| **GETCAPS** | answered from **STBY_CR_CCC_CONFIG_GETCAPS**: only the capabilities the secondary logic really has |
| **ENEC / DISEC** | at least the **ENCR/DISCR** bits; no configuration register needed |

| Optional | Notes |
|---|---|
| **ENTDAA, RSTDAA, SETDASA, SETAASA, SETNEWDA** | via **STBY_CR_DEVICE_ADDR** (ENTDAA also uses DEVICE_CHAR and DEVICE_PID_LO). Enable each DAA method with **DAA_ENTDAA_ENABLE / DAA_SETDASA_ENABLE / DAA_SETAASA_ENABLE** according to the capability bits. |
| **GETPID, GETBCR, GETDCR** | via DEVICE_CHAR / DEVICE_PID_LO. **Conditionally required**: if ENTDAA is supported, all three are required. |
| **RSTACT** | via **STBY_CR_CCC_CONFIG_RSTACT_PARAMS**, including the RSTACT + Target Reset Pattern flows. If the active controller resets the secondary logic: raise **STBY_CR_OP_RSTACT_STAT** **or** reset internally (implementer's choice). |
| **DEFTGTS, DEFGRPA** | captured automatically into the **IBI queue/ring** (§6.17.3.2) |

##### 6.17.3.1.2 CCCs Serviced by Extensions to Secondary Controller Logic

Other I3C CCCs can be handled by **standard extensions** of the secondary logic, exposed as
**vendor-specific extended capability** instances.

##### 6.17.3.1.3 CCCs Serviced by Other Mechanisms

Anything else is treated as a read- or write-type transaction for software through the **TTI**,
or as a custom-CCC **extension** with vendor configuration registers.

##### 6.17.3.1.4 Implications for Minimal Standby Controller Use Case (Informative)

A minimal standby controller is **usually the active controller** and does most bus
configuration. It hands the role **briefly** to **limited-function secondaries** that:

- use only the **minimum bus management** procedures (no configuration);
- **hand the role back** when done, ideally by sending a **CRR**, and should advertise
  **auto pass-back** in **GETCAPS format 2 / CRCAPS**.

**Pairing a minimal standby controller with a full-featured secondary can go wrong:**

- the secondary does **bus configuration** the host can't track;
- it sends the host **CCCs or private transfers** expecting answers the host can't give;
- it **changes the host's DA or sends RSTDAA**, which may be **fatal** (above).

Use minimal standby controllers only where other secondaries have **tightly limited** roles.
Otherwise choose a full-featured one.

#### 6.17.3.2 Receiving Broadcast DEFTGTS and DEFGRPA CCCs

While **STBY_CR_ENABLE_INIT = 10**, the secondary logic **captures every DEFTGTS and DEFGRPA**
(CCC + data) into:

- **PIO:** the **IBI queue** (IBI_PORT): one or more IBI Status Descriptors with data DWORDs, as for
  IBIs (H6 §6.9.1). **The first data DWORD holds 7E in byte 0 and the command code in byte 1**,
  then the data. It's split into several reports by **QUEUE_THLD_CTRL.IBI_DATA_SEGMENT_SIZE**, with
  **LAST_STATUS = 1 only on the last**.
- **DMA:** the IBI ring pair of the bundle in **STBY_CR_CONTROL.BCAST_CCC_IBI_RING** (which must be
  enabled with an initialised IBI pair). Same data layout, split by **CHUNK_SIZE**, LAST_STATUS as
  above.
- **Every such status descriptor has STATUS_TYPE = 111** (H11 §8.6.7).

```
offset 0x0  IBI Status Descriptor            (inline in PIO; on status ring in DMA)
       0x4  7E   (Broadcast Address)
       0x5  CCC code (e.g. 0x08 DEFTGTS, 0x2B DEFGRPA)
       0x6  first CCC data byte (or the Defining Byte, if the CCC has one)
       0x7… next bytes, per the CCC format
```

(In DMA, offsets 0x0–0x3 are the status-ring descriptor, and the data chunks start at offset 0x4.)

Implementers may capture **other broadcast CCCs too**, in the same format.

> **What the driver does with it.** Parse DEFTGTS entries (B9: count, then 4 bytes per device:
> DA, DCR, BCR, static address), and rebuild its **DAT** and device list, so that if it
> becomes active it knows the bus. Then clear **HANDOFF_DELAY_NACK** (§6.17.4) so the
> controller can accept the role.

#### 6.17.3.3 Simple Controller Role Request

Recommended even for minimal standby controllers. Advertised by **SIMPLE_CRR_SUPPORT = 1**.

- The driver writes **STBY_CR_CONTROL.CR_REQUEST_SEND = 1** (write-only). The controller captures
  the request and reports progress in **STBY_CR_STATUS.SIMPLE_CRR_STATUS**.
- **Only one pending request, and it can't be cancelled.** Writes are ignored while the status is
  **001** (pending).
- The secondary logic sends the CRR (an IBI with its address/R) **at the first opportunity after Bus
  Available**.
- When the active controller answers, **CRR_RESPONSE_STAT** is raised and SIMPLE_CRR_STATUS is ≥ 010
  (ACKed or NACKed etc.).
- After a NACK the driver may try again (the controller won't stop it), even though the active
  controller may follow the NACK with **DISEC (DISCR)**.
- **An ACK doesn't guarantee a GETACCCR**: handoff can be now or later, possibly after re-syncing
  this device. **Prime first (§6.17.4), then send the CRR.**

### 6.17.4 Transition from Standby Controller Mode to Active Controller Mode

**Priming** (ready to accept GETACCCR) happens in one of two ways:

- **Direct prime after transition:** ACR_FSM_OP_SELECT was 0, and the driver writes **1**;
- **Auto-prime with transition:** **PRIME_ACCEPT_GETACCCR = 1** was latched when the special command
  was accepted, and the transition succeeded.

The driver can un-prime (write 0) and re-prime (write 1) later. (On a minimal implementation the
field may not be writable in standby.)

**The CRR is optional**: the active controller may send GETACCCR unprompted. Typical order: **prime,
then CRR**.

**Deep sleep:** a controller with a deep-sleep state **sets HANDOFF_DEEP_SLEEP = 1 automatically** on
waking (it may have missed DEFTGTS/DEFGRPA), so the active controller knows to re-send them.
Software may also set it.

**Readiness conditions (all must hold, and keep holding):**

| # | Condition |
|---|---|
| 1 | secondary logic configured and enabled (**STBY_CR_ENABLE_INIT ≠ 0**) |
| 2 | bus logic configured (**BUS_ENABLE = 1**) |
| 3 | **valid DA** in STBY_CR_DEVICE_ADDR (**DYNAMIC_ADDR_VALID = 1**). A **Target Reset action that resets the DA** (per RSTACT_PARAMS) **revokes readiness.** |
| 4 | **ACR_FSM_OP_SELECT = 1** |
| 5 | **no unprocessed DEFTGTS/DEFGRPA**: **HANDOFF_DELAY_NACK** is set (1) when one arrives, and **software clears it (write 1) after processing** |
| 6 | (if the TTI is enabled) **no unprocessed incoming writes** (private writes, other CCCs): **PENDING_RX_NACK**, cleared by software (W1C) |

Notes on #5:

- receiving DEFTGTS/DEFGRPA **clears HANDOFF_DEEP_SLEEP** (re-sync has begun), and the data goes to
  the IBI queue/ring;
- **HANDOFF_DEEP_SLEEP is never used to decide acceptance**;
- with the TTI, check that all request descriptors for those CCCs have been processed (they may
  arrive again). Without the TTI, some extended logic must process them and clear the flag
  automatically;
- an active controller that **keeps re-sending** them can keep the gate closed; the standby
  controller can't stop that.

**When everything holds**, the secondary logic **automatically ACKs GETACCCR** to its DA and returns
**its DA + correct parity**.

- Acceptance doesn't **require** the TTI, but **processing DEFTGTS/DEFGRPA** needs either the TTI or
  the IBI queue/ring capture.
- With the TTI on, those broadcasts look like write transactions.

**After acceptance** (the active controller drives **STOP**): join the handoff procedure (B18),
**enable the bus logic (start SCL generation)**, and **assert the role in time** to avoid CE3.

| Interrupt (Table 10) | Meaning |
|---|---|
| **STBY_CR_ACCEPT_NACKED_STAT** | GETACCCR **NACKed**: readiness not met (§6.17.4.1) |
| **STBY_CR_ACCEPT_OK_STAT** | ACKed and handoff completed with STOP → **now active** |
| **STBY_CR_ACCEPT_ERR_STAT** | ACKed but the handoff wasn't completed (e.g. the active controller sent **Sr + 7E** instead of STOP) → **still standby, still primed** |

- Several events may be set (several attempts). **OK + others, with AC_CURRENT_OWN = 1** → the last
  attempt succeeded. **Clear the Table 10 events** once active, so they're not confused with later
  transitions.
- **AC_CURRENT_OWN = 0** → still standby. Until a transition succeeds, the driver can **revoke**
  readiness (ACR_FSM_OP_SELECT = 0).

Flow (Figs. 38–39): (optional CRR → ACKed → CRR_RESPONSE_STAT) → prime (vector = 1) → the active
controller shares configuration: DEFTGTS arrives → **HANDOFF_DELAY_NACK set** → GETSTATUS(PRECR)
answered **"busy"** / GETACCCR **NACKed** → the driver updates its DAT and reconfigures → clears
HANDOFF_DELAY_NACK → GETSTATUS shows **ready** → GETACCCR ACKed + DA + parity → **STOP** → active
(drive SCL within 100 µs, answer SDA-low requests) → STBY_CR_ACCEPT_OK_STAT.

#### 6.17.4.1 Conditions for Not Accepting the GETACCCR CCC

**GETACCCR is NACKed if ACR_FSM_OP_SELECT = 0.** Situations where that happens:

- it entered standby **not primed** (PRIME_ACCEPT_GETACCCR = 0);
- it initialised in standby with the vector = 0;
- it was primed but the driver later wrote 0.

It's also NACKed while **HANDOFF_DELAY_NACK = 1** or **PENDING_RX_NACK = 1**. Each NACK raises
**STBY_CR_ACCEPT_NACKED_STAT**, and the controller stays in standby.

**To clear the blockers** (after the interrupt, or in advance):

- vector 0 → **write 1**;
- HANDOFF_DELAY_NACK = 1 → **process DEFTGTS/DEFGRPA, then W1C**;
- PENDING_RX_NACK = 1 → **consume the pending writes, then W1C**.

#### 6.17.4.2 Reporting Deep Sleep State Before Handoff

The active controller checks **GETSTATUS(PRECR)** to see whether a secondary woke from deep sleep
and needs re-syncing (B18). The HCI controller lets deep sleep be reported **by the driver or by
internal logic** (PM transitions, H2 §6.1.4.1) through **HANDOFF_DEEP_SLEEP**:

- **set automatically** on returning from any PM state where bus configuration might have been
  missed;
- the driver may also set it at any time;
- **sticky** until: controller reset; **at least one DEFTGTS received** (the active controller is
  re-syncing); or **GETACCCR accepted** and the transition succeeds.

The secondary logic answers **GETSTATUS(PRECR)** from it: **LSB bit 0 = "Deep Sleep Detected"**.
**MSB = 0x00** by default (vendor-specific; configurable through a vendor register).

**It's the active controller's decision** whether to re-sync. **The secondary must not refuse the
role just because HANDOFF_DEEP_SLEEP = 1**: if nothing changed, the active controller may hand over
without sending configuration.

## 6.18 Dead Bus Recovery

**Optional.** It lets the controller:

- recover when **another active controller becomes unresponsive** and never hands the role over;
- **join a bus** and find out whether an active controller is **present but unresponsive** (e.g.
  momentarily unable to answer a Hot-Join) or **absent**;
- in either case, **claim the role** using I3C's **Error Type DBR** flow (B10).

It's for systems where the other controller's reliability **can't be guaranteed**, but the host
must be able to regain the bus in a defined way. It works with the optional secondary logic
(controllers that can start active **or** secondary, §6.17.1 Option 4).

**Required parts:**

- **DBR logic** to test for a present and responsive active controller:
  - the I3C **DBR error flow**;
  - a **limited START request**: **pull SDA low and time whether SCL goes low in response**;
  - an optional **IBI initiator with address arbitration**: drive a configurable address **only if
    SCL goes low** (a completed START).
- **DBR FSM**: driver-written configuration and trigger registers, readable status registers (did
  it become active?), and the alternative outcome of **enabling standby mode** (secondary,
  §6.17.1.3) if a responsive active controller exists.
- optional hooks into vendor secondary-logic or target capabilities;
- a **timer-based interrupt** with the result (became active, or joined as secondary);
- **extensions:** the **DBR extended capability** (H10 §7.7.6) and an **Internal Control
  sub-command** (H11 §8.4.2.8) that runs the test and enters the right mode.

Architecture (Fig. 42): the Fig. 3 controller with the bus logic **on standby**, plus **DBR logic**
(DBR detector, IBI initiator), the FSM managing the bus logic's operational state, and the DBR
registers.

> **How DBR works on the wire (I3C, B10).** Pull SDA low (a START request) and wait. A live
> active controller answers by pulling SCL low within a bounded time (then it's a real START,
> and the IBI initiator can send an address/IBI or Hot-Join). If SCL stays high past the
> timeout, nobody is driving the bus, so this controller takes over: completes the START,
> drives SCL, and becomes active. The outcome lands in AC_CURRENT_OWN and ACR_FSM_OP_SELECT
> without the driver writing them.

## Check yourself

1. Option 2 vs Option 3: what order of BUS_ENABLE, ACR_FSM_OP_SELECT and STBY_CR_ENABLE_INIT
   writes selects each, and why does order matter?
2. The handoff response says 0x0 SUCCESS, but you also see ACR_HANDOFF_ERR_M3_STAT. What
   happened, and which mode are you in?
3. In standby, the active controller sends DEFTGTS and then GETACCCR within 50 µs. What does the
   bus see, and what must the driver do to let the next GETACCCR succeed?
4. Why must a standby controller that supports no DAA method treat RSTDAA as fatal?
