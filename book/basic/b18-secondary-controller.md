# B18 · Secondary controller (F004)

I3C Basic v1.2 §6.5. How a bus with several controller-capable devices passes the
**Controller Role** around: roles and terminology, handoff preparation, the
electrical handoff edge by edge, and what a secondary controller must and may do once it
holds the bus.

## 6.5 F004: Secondary Controller

| Field | Value |
|---|---|
| Feature ID | F004 |
| Version | 1, last updated in I3C v1.2 |
| Incompatible with | none |
| In I3C Basic | **yes** |

### 6.5.1 Scope and purpose (informative)

Implementing F004 means implementing every *shall* of §6.5.3, any *may*s, and
(recommended) the *should*s. (The spec text says "Section 6.1" here; that's a typo for 6.5.)

### 6.5.2 Technical overview (informative)

A **Secondary Controller** is a device that **starts life as a target** but can accept
the **Active Controller** role from the current Active Controller. A secondary doesn't
have to be able to configure the bus: it can exist only for a special feature, for
power saving (e.g. a sensor hub that runs the bus while the application processor
sleeps), and so on. The minimum it must do is in 6.5.3.3.1 and 6.5.3.3.2.

### 6.5.3 Technical specification

**The vocabulary, made precise:**

| Term | Meaning |
|---|---|
| **Controller-capable device** | any device that can be Active Controller (BCR[7:6] = `01`) |
| **Active Controller** | the one device driving SCL now. It holds the **Controller Role**. |
| **Primary Controller** | the **first** Active Controller: it initialises the bus, it's the authority for initial configuration (including legacy I²C devices), and it **must** be able to do every required bus-configuration procedure |
| **Secondary Controller** | a controller-capable device currently acting as a target |

Rules:

- Every controller-capable device must support the **required bus management**
  procedures while active. **At least one** must support the **required bus
  configuration** procedures (that's the primary).
- A secondary may do some configuration (6.5.3.3). If it meets a condition it can't
  handle, it **should defer, or pass the role on** to a more capable device.
- After initialisation, the primary may hand the role to any secondary.
- Role passing can be **cooperative** (back and forth) or **directed** (one device
  orchestrates who gets it next).
- A secondary **asks** with a **Controller Role Request** (CRR, B7 §4.3.6.3), or the
  active controller simply **chooses** one, even unasked.
- **Passing is always initiated by the current Active Controller.** The secondary
  can't take the bus; it can only request it.

After accepting a CRR, or choosing a recipient, the active controller should:

1. **prepare** the bus and the recipient (6.5.3.1);
2. **hand off** (6.5.3.2);
3. **watch** that the new controller really takes the bus (CE3, B10 §4.3.8.2.4).

Often the previous controller asks for the role back later, or the secondary hands it
back automatically when it's done. Some systems designate one device as the role
manager. While active, a secondary may limit itself to a subset of what it can do, such
as no configuration at all.

#### 6.5.3.1 Preparing for handoff

Whatever the reason for the handoff, the active controller may need to send some CCCs
first. The spec gives a generalised flow (Fig. 148) and this recommended procedure:

1. **Is the recipient alive?** (Only needed if it didn't send a CRR.) Send
   **GETSTATUS**. No answer → it's unresponsive. If **bits 7:6 = `11`**, it can't take
   part in handoff preparation now → **stop**, and possibly start error recovery.
2. **Quieten the bus:** **DISEC** (broadcast or direct) to disable Hot-Join, IBIs, CRRs or
   anything else that could disturb the handoff. **The new controller should re-enable
   them afterwards.**
3. **Multi-lane:** if the active controller isn't sure the recipient supports the ML
   modes and codings that targets are configured for, **reconfigure every ML target to a
   frame format the recipient supports** (MLANE, B20), possibly all the way back to
   **1-lane**.
4. **Activity state:** if the recipient needs a different activity state before handoff,
   the controller **shall** send the right **ENTASx** (broadcast or direct). The
   recipient's needs are reported by **GETMXDS(CRHDLY)**.
5. **Resync a sleeper:** if the recipient was in deep sleep and may have stale tables,
   send **DEFTGTS** and **DEFGRPA**, then **poll GETSTATUS(PRECR)** until it says it has
   processed them and is ready.

Steps 2–4 can come in any order. **Step 5 (resync) goes last**, right before the
readiness poll.

**Capability data:** the controller reads what it needs from **GETMXDS(CRHDLY)** and
**GETCAPS(CRCAPS)**:

- if it doesn't already have the information and needs it, it **shall** gather it before
  the steps that depend on it;
- cached data from earlier is fine;
- the decisions about the steps above must be based on what the recipient returned.

When the bus is set up correctly and the recipient says it's ready, the controller
**shall** start the handoff procedure.

> **Practical reading.** The prep list exists because the new controller inherits
> the bus **as it is**: any IBI enable, ML mode or activity state it doesn't understand
> becomes its problem. Hand over the simplest bus state the recipient is guaranteed to
> understand.

#### 6.5.3.2 Controller to Controller Handoff Procedure

The active controller sends **GETACCCR** (B9 §4.3.7.3.16). If the recipient accepted
(it returns its own address, with the correct parity), the controller sends a **STOP**
and **lets go of SCL**. After the STOP and **Bus Available**, the recipient is the Active
Controller. The old controller should watch that the new one asserts the role (CE3).

**Edge by edge** (CCR = current controller, NCR = new controller; Fig. 89):

1. End of a successful GETACCCR: the CCR drives SCL and SDA; the NCR has both in High-Z.
2. The CCR raises **SCL** while holding SDA **low**.
3. After **tSU_STO**, the CCR raises **SDA** (actively or via its open-drain-class
   pull-up). **Once SDA is high, it must be on the pull-up** (not push-pull). That's the
   STOP.
4. The NCR sees SDA high and waits **tSCO + time of flight**, then **at the same time**:
   - **drives SCL high** (overlapping the CCR's drive: same level, no conflict);
   - **enables its own open-drain-class pull-up** on SDA, in parallel with the CCR's.
   (tSCO applies to the NCR because it is still acting as a target.) The worst case is
   when the CCR used the pull-up to raise SDA, because the slow rise delays the NCR's
   detection.
5. After **tCRHPOverlap**, the CCR **releases SCL** and **turns off its pull-up**. To be
   sure the NCR has had time to take over, **tCRHPOverlap ≥ tDIG_OD_L(min)**, counted
   (worst case) from the bottom of the open-drain SDA rise.
6. During **tNEWCRLock** the NCR **must not drive SDA low**. After it, the NCR may pull
   SDA low = **START**. So may **targets** (SDA is only held up by the pull-up), e.g. for
   an IBI. tNEWCRLock is like tAVAL (I3C) or tBUF (I²C): **different for pure and mixed
   buses**, counted from the open-drain SDA rise.
7. After **tCAS**, the NCR drives SCL low (the first falling edge). From then on it
   drives SCL push-pull and sends the **arbitrable address** (7E, or wins an arbitration
   against an IBI) in open drain.

**Asserting the role:**

- The new controller **should send a START within 100 µs**, or within the time its
  activity state allows (GETMXDS CRHDLY), whichever is longer.
- If it hasn't started anything and **someone pulls SDA low** (a target's IBI or HJ), it
  **shall** answer by **pulling SCL low**, making that a START, and then carry on with any
  valid activity.
- If it **doesn't pull SCL low within 100 µs** of SDA going low, it **may lose the role**
  back to the old controller. The old controller runs the **CE3** check to avoid a hung
  bus (B10).

> **Why the overlap trick works.** At every instant at least one device holds SCL high
> and at least one pull-up holds SDA high. Both lines are *idle-high*, so having both
> devices drive "high" together is harmless. The new controller takes ownership
> **before** the old one lets go. It's the same principle as the SDR ACK→data overlap,
> applied to the clock line and the pull-up.

#### 6.5.3.3 Secondary Controller Functions

- A secondary joins as a **target** (at init or by Hot-Join) and answers the required
  CCCs like any target.
- It **shall** report **BCR[7:6] = `01`** (controller-capable). The active controller
  uses this to know it must send **DEFTGTS / DEFGRPA** so the secondary keeps its tables
  current.
- Secondaries that need special preparation advertise it through **defining-byte CCCs**:
  - **GETSTATUS format 2 / PRECR**;
  - **GETMXDS format 3 / CRHDLY**;
  - **GETCAPS format 2 / CRCAPS**.
- **Low power or deep sleep:** a secondary may sleep on inactivity, but it **should wake
  up when it sees the relevant CCCs**: the controller may check it's online (B10
  §4.3.8.2.5) before starting preparation, especially when the handoff wasn't requested.
  - It must then wake, answer the preparation CCCs and stay ready, unless constrained.
  - If it's constrained, it may say so with **GETSTATUS format 1 bits 7:6 = `11`**.
  - If it supports **GETSTATUS(PRECR)**, it **shall treat receiving that CCC as a definite
    sign that a handoff is coming soon**.
- It may **request** the role (CRR) and may **accept** it from any active controller,
  including the primary.
- Once active, it keeps the bus until it grants it to someone else. Meanwhile it may face
  **IBIs, Hot-Joins and CRRs** (from another secondary or from the previous controller).
- It must handle the scenarios of 6.5.3.3.1–6.5.3.3.9 within its capabilities. For any
  request it chooses not to handle (e.g. a Hot-Join), it may **DISEC** that event and/or
  **hand the role on** to a more capable controller. ENEC/DISEC and other management
  CCCs are always available to it.

##### 6.5.3.3.1 Hardware and software requirements

A secondary that can act as Active Controller **shall** have:

1. **Memory** for:
   - every device's capabilities and functions at system level;
   - every dynamic address;
   - every device's supported transfer protocols (SDR, HDR modes…);
   - active **group addresses** and their member lists (if supported);
   - every device's current **ML modes and codings** (if supported);
2. the **link requirements of IBI-capable targets** (e.g. max clock speed, maximum IBI
   payload length);
3. the **transfer capabilities** needed to talk to every device.

##### 6.5.3.3.2 Minimum bus management procedures

It **shall**:

1. **Snoop DEFTGTS.** During initialisation, watch for the primary's DEFTGTS, and later
   for any controller's updated DEFTGTS (after address changes or Hot-Joins). Take the
   addresses and characteristics of all devices from **the most recent one**. It **may**
   also snoop ENTDAA.
2. **Manage IBIs.** It must know what each target's IBI means, and if it accepts one,
   service it properly (6.5.3.3.5).
3. **Pass the role on**, to the primary or a previous controller, using **GETACCCR**. It
   should also handle CRRs from other controller-capable devices.

If, while active, it changes bus or device state (activity states, disabled events…),
it **should restore** that state, or one compatible with it, **before handing the role
on**.

> **RTL/firmware hint.** "Snoop DEFTGTS" means the secondary's *target* logic must
> capture a broadcast CCC with a long payload (4 bytes per entry) into a buffer, even
> though it isn't addressed. Size that buffer for the largest bus you support.

##### 6.5.3.3.3 Bus configuration procedures

A configuration-capable secondary **may**:

1. **Run DAA for Hot-Join devices.** It needs system-level knowledge to give them the
   right priority (address). It may also run DAA without a Hot-Join, reset addresses, or
   assign them directly. **If it changes the configuration, it shall send DEFTGTS** so the
   other controllers know.
2. **Manage group addresses** with SETGRPA, RSTGRPA, DEFGRPA. It **shall** snoop DEFGRPA
   when DEFTGTS reports groups, and **if it changes groups, shall send DEFTGTS and
   DEFGRPA**.
3. **Configure ML** for ML-capable devices with **MLANE** (B20).

It **shall advertise** what it can do in **CRCAP1** (GETCAPS format 2 / CRCAPS). Using
these powers is optional, depending on its capabilities, instructions from other
controllers (including the primary) and its use cases.

##### 6.5.3.3.4 Reduced functionality secondary controllers

**No bus configuration at all** is allowed. It defers or hands off when needed. Minimum:

1. memory for the addresses and characteristics of **the targets it works with**;
2. memory for the address and characteristics of **the controller it will hand the bus
   back to**.

##### 6.5.3.3.5 In-band interrupt handling

- It may **accept or refuse** any IBI, deciding by the address in the arbitrated header
  and its use case. If it accepts, it **shall** service it normally. (The spec cites "§5.1.6.2", which is
  stale numbering from the full spec; in Basic the IBI rules are §4.3.6.2, B7.)
- If it refuses a particular target: it **should DISEC (DISINT) that target** and leave
  that IBI to a capable controller.
- If it refuses **all** IBIs: it **should broadcast DISEC (DISINT)**.
- A secondary that refuses IBIs **should plan to hand the role on soon**: targets may
  misbehave if their IBIs go unserviced for long.

##### 6.5.3.3.6 Hot-Join management

- **Supports Hot-Join:** handle it while active (B6 §4.3.5), **or** defer with
  **broadcast DISEC (DISHJ)** and let a capable controller deal with it.
- **Doesn't support it:** **shall deny** Hot-Join requests (NACK the 0x02 header) and
  defer to another controller.

##### 6.5.3.3.7 Group address management

- **Supports groups:** may set and reset groups (B2 §4.3.4.4) and pass group data on
  with **DEFGRPA**.
- **Doesn't:** **shall not** send group CCCs, and can't take part in passing group data,
  before or after handoff.
- If the role passes **through** a group-unaware secondary that doesn't forward DEFGRPA,
  **the previous or a later controller** is responsible for fixing any resulting group
  inconsistencies.

##### 6.5.3.3.8 Multi-lane management

- **ML-capable:** it may configure ML devices while active (B20). It **shall rely on the
  previous controller** to have put the bus in a **compatible ML frame format** before
  handoff.
- **Not ML-capable:** the **active controller shall set every ML device back to 1-lane**
  before handing over.

##### 6.5.3.3.9 Interoperability among controllers based on different I3C versions

Mixing controller versions creates traps. The system designer must consider:

- **v1.1+ features** (ML, group addressing, HDR flow control): an older controller may not
  know them and could be **harmed if they're left enabled** when it takes over.
- **Target-initiated requests from newer specs** (e.g. D2D tunnelling): an older
  controller may not understand or handle them.
- **Handoffs between controllers of different versions:** the designer must make sure
  handoffs work without losing communication. Some controllers expect particular
  preparation (6.5.3.1).

> **Status in this course's RTL.** The labs' target answers GETACCCR with a NACK
> (BCR[7:6] = `00`, target-only), and the controller never hands off. A secondary
> controller lab would add: a DEFTGTS snooper, the GETACCCR ACK with odd-parity address
> response, the 7-step overlap above with tCRHPOverlap / tNEWCRLock / tCAS counters, and
> a CE3 watchdog on the old controller.

## Check yourself

1. Why must the CCR switch SDA to its *open-drain-class pull-up* once SDA is high in
   step 3, rather than keep driving it push-pull?
2. A secondary that can't do DAA takes the bus, and a new device Hot-Joins. List its
   options.
3. Why does the resync step (DEFTGTS/DEFGRPA) come *after* DISEC and the ML
   reconfiguration?
4. What stops the old controller from waiting forever if the new one never drives the bus?
