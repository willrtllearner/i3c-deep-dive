# B7 · In-Band Interrupts and controller requests

I3C Basic v1.2 §4.3.6. Interrupts carried on the two bus wires: priorities, the
controller's three possible answers, the Mandatory Data Byte, the Pending Read
Notification contract, Controller Role Requests, and how the controller keeps
the bus open to requests.

## 4.3.6 In-Band Interrupt

An IBI replaces an interrupt wire: a target with something to report wins the
arbitrable header with its own address and R, and the controller decides
whether to accept.

### 4.3.6.1 Priority level

**Priority is the address.** Arbitration lets 0 bits beat 1 bits, so lower
addresses always win. IBIs and Controller Role Requests from low-address devices
are served first. The controller therefore **chooses priorities when it assigns
addresses** in DAA: important interrupt sources get low addresses. Combine this
with the header-acceleration rule from B3 (requesters in 7'h03–7'h3F), and you
see why address planning is an architecture decision.

### 4.3.6.2 I3C Basic target interrupt request

**How to request:** drive your dynamic address into the arbitrable header after
a START (never after an Sr). If no START comes within Bus Available, make your
own START by pulling SDA low and wait for the controller to pull SCL low. Then
send your address and **RnW = 1**.

If several targets request after the same START, the controller serves them in
priority order. **A target that lost arbitration may try again, but not before
the next Bus Available condition.**

> **RTL note.** That last rule is easy to miss: a loser must not jump into the
> very next START. The reference target keeps a `lost_wait_avail` flag, set when
> it loses header arbitration and cleared by Bus Available, that blocks
> joining a controller START until then.

**The controller's three answers:**

1. **Accept: ACK.** What happens next depends on the target's **BCR[2]**:
   - **BCR[2] = 1:** the controller **must** read the **Mandatory Data Byte**
     at any read speed the target supports. It can't refuse it: after the ACK the
     target takes over SDA push-pull (the handoff in B3, 4.3.2.3.2). After the
     MDB the target may send more bytes, up to its IBI payload limit (set with
     SETMRL), ending with T = 0. The controller may take them or cut them off,
     depending on the private contract and its own capacity. Then STOP or Sr.
     If the controller ends the transfer before reading every byte, **the target
     must not repeat the IBI**: the controller has seen the request and will
     handle it later, by re-reading everything (short packets), resuming where
     it stopped (FIFOs) or abandoning it (e.g. timing-control data). Those
     follow-ups are a private contract, and data may change meanwhile.
   - **BCR[2] = 0:** after the ACK the controller ends the message any legal way:
     STOP or Sr.
2. **Refuse, keep interrupts enabled: passive NACK.** The target usually tries
   again after the next Bus Available, or on the next START.
3. **Refuse and disable: NACK, then Sr, then DISEC(DISINT) to that target.**
   ENEC(ENINT) re-enables later. Before disabling, the controller should clear
   any interrupts it has already ACKed.

**Pre-empting for a higher-priority transfer.** If the controller expects to need
the bus for something more urgent than the IBI would allow, it may deny the
request, **or drive a higher-priority device's address itself** and hold SCL low
until that transaction starts.

**Losers.** All but one simultaneous requester lose. They *may* retry at the
next Bus Available condition, but aren't obliged to.

> **Pitfall: the IBI live-lock.** A NACKed IBI is still pending, so the target
> wins *every* 7E header the controller sends afterwards, and the controller
> never gets to send the DISEC that would stop it. Answer 3 above is the way
> out: after the NACK, continue with an **Sr**, where nobody can arbitrate, and
> send the DISEC (or anything else) in the same frame. The reference
> controller does exactly this (`RESUME` in `rtl/i3c_ctrl.sv`);
> `test_ibi_nack_retry_and_disec` fails without it.

#### 4.3.6.2.1 Mandatory Data Byte

It's "mandatory" because once the controller ACKs, the target owns SDA and the
controller can't decline the first byte. It can only stop *later* bytes
(abort at a T-bit, B3). Presence is advertised by BCR[2].

| Field | Bits | Meaning |
|---|---|---|
| Interrupt Group Identifier | MDB[7:5] | category |
| Specific Interrupt Identifier | MDB[4:0] | the event within the category |

| MDB[7:5] | Category | Notes |
|---|---|---|
| `000` | User defined | vendor-defined values |
| `001` | I3C WG | 0x0D error with extra bytes in the payload, 0x0E generic error without extra bytes, 0x12 monitoring-device interrupt enabling, 0x17 D2DT; the rest reserved by the I3C WG |
| `010` | Other MIPI groups | Camera WG and Debug WG ranges, other values reserved by MIPI |
| `011` | Non-MIPI | allocated for uses outside MIPI |
| `100` | Timing | vendor-defined (timing control, B19) |
| `101` | **Pending Read Notification** | 0x0D Debug WG, 0x0E **MCTP packet**, 0x10–0x1F vendor; others I3C WG reserved |
| `110`, `111` | reserved | |

MIPI keeps a public registry of MDB values; use it rather than inventing codes in
reserved ranges.

#### 4.3.6.2.2 Pending Read Notification

A contract that turns an IBI into "I have a message for you; read it next".

- **Advertised** by the target with **bit 6 of GETCAP3** (third byte of GETCAPS
  format 1). Targets should not send such IBIs until enabled; *how* they are
  enabled is not defined (private contract, or per assigned MDB value).
- **Signalled** with an IBI whose **MDB[7:5] = 3'b101**. MDB[4:0] identifies the
  kind (I3C WG assigned, e.g. MCTP 0x0E, or vendor range).
- **Acceptance = the controller reads the MDB.** From that moment the
  notification is *active* and the data must be returned on the **next private
  read**. If the controller NACKs the IBI or stops before reading the MDB, it has
  not accepted, and the target may try later.
- The controller **should** read any extra IBI payload bytes, which describe the
  data (format depends on MDB[4:0]).
- **The controller's obligation:** after accepting, it must eventually issue a
  private read to get the data, immediately or later, but **before** anything
  that would reset the target or let another queued private read steal the data.
  It may collect notifications from several targets and serve them in any order.
- The read may be SDR or HDR (choice by contract, or by MDB/payload). A target
  may dedicate certain HDR read command codes to the active notification and keep
  serving others.
- The controller keeps the association: data ↔ MDB ↔ extra payload bytes.

**One active notification per target.** While one is waiting:

- no IBI with a *new* pending-read MDB (other MDBs, such as errors, are fine);
- if the controller is slow, the target may resend the **same** MDB as a
  reminder; the latest IBI is the notification, and only one read is needed. The
  target must refuse (NACK) any extra reads the controller issues because of
  reminders;
- the target keeps the data available unless an error prevents it. If it can't
  return the data, it NACKs the read and should report the error with another IBI.

> **Design note.** This is exactly the shape of MCTP-over-I3C: the device raises
> an IBI with MDB 0xAE (`101` + `01110`), and the host must read the packet before
> doing anything that could lose it. An HCI controller's "auto-command" feature
> (H6) exists to issue that read automatically.

### 4.3.6.3 I3C secondary controller requests to be Active Controller

1. Wait for a START (not an Sr), or for Bus Available and make your own START.
2. After the START, send **your own dynamic address with RnW = 0**.
3. If you win arbitration and the Active Controller is willing to hand over, it
   ACKs.

Every controller-capable device uses this flow, including a former Active
Controller that wants the role back. After ACKing, the Active Controller
should prepare for handoff promptly (B18, §6.5.3.1). The requester must stay
ready: no low-power or deep-sleep state, and answer every CCC the Active
Controller uses while preparing. The handoff itself is in §6.5.3.2.

### 4.3.6.4 I3C Basic Active Controller initiating a transaction

To keep the bus open to requests even when it is busy (and nobody can wait for
Bus Available), the controller **may start new frames with START + 7E** instead
of chaining everything with Sr. Any device can then put its address into the
arbitrable header. If one wins, the controller ACKs or NACKs; if none does, the
controller carries on with an Sr or other traffic.

If instead it starts with a target's own address and RnW, the same value a
requesting target would send, there may be no clear winner, and a retry is
needed (B3, 4.3.2.2.3).

> **Design note.** "Always START + 7E" costs one header per frame but bounds IBI
> latency to one frame. "Chain everything with Sr" maximises throughput but can
> starve interrupts. HCI exposes the choice as `HC_CONTROL.IBA_INCLUDE` plus the
> TOC bit per command (H5).

## Check yourself

1. A target with BCR[2] = 1 wins an IBI, but the controller only wants to know
   *who* interrupted. What is the minimum it must read, and why?
2. The controller accepts a Pending Read Notification and then, before reading,
   sends RSTACT + Target Reset to that device. Which rule did it break, and what
   happens to the data?
3. Address 0x09 and 0x0A both request after the same START. 0x0A loses. The
   controller's next START comes 400 ns later. May 0x0A join it?
