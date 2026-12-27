# H8 · Scheduled Commands

MIPI I3C HCI v1.2 §6.16 (new in v1.2, optional). The controller runs **Transfer
Commands on its own timer**, so periodic sensor polling or heartbeat writes need no CPU
wake-ups. It covers three handler types (simple table, command sequence, DMA schedule
buffer), tick intervals and horizons, priorities, missed ticks, and interaction with
abort.

## 6.16 Scheduled Commands

**Idea:** offload **frequent, repetitive transfers** to the controller. A **timer** in the clock
logic triggers stored commands. The **Scheduled Commands logic** becomes another operating
context behind the same **MUX** that selects PIO or DMA (Fig. 29). Its registers sit in a
**Scheduled Commands extended capability** (H10 §7.7.8–7.7.10).

**MUX rules:** it switches to scheduled commands **only when the current mode has finished a
sequence**: never in the middle of a TOC = 0 sequence, and never while other commands are still
queued. It switches back when the scheduled work is done.

**Enabling:** read and configure the extended capability, then set **R/S** in its
**SCHEDULE_CONFIG** register. **Clear R/S before changing configuration or entries.**

**Abort interaction:** a **global Host Controller Abort** (H5 §6.8.4) aborts scheduled processing
and **clears R/S** in every scheduled-commands structure. To continue: **clear the global
ABORTED state, then set R/S = 1 again**.

**Command formats:** the implementer decides:

- general use: **Transfer Command Format 1** only (the same as the command queues/rings, H11
  §8.4);
- specialised use: **Format 2** only (TCRI §7.2.2), or **both** (TCRI Annex A.2).

**Handler types** (Table 8), each with its own extended capability structure:

| Type | Model | Instances allowed |
|---|---|---|
| 0 | implementer-defined | 1 |
| **1** | **Simple Table**: up to 16 entries, one command each | **1** |
| **2** | **Command Sequence**: up to 8 commands, register-based, repeated over up to 16 targets | **up to 8** |
| **3** | **Schedule Buffer**: up to 255 Transfer Descriptors in host memory (DMA) | **up to 8** (counted together with type 2) |
| 4–15 | reserved | – |

Combinations are allowed. **Each instance has its own R/S**, so instances are enabled
independently.

### 6.16.1 Common Aspects of Command Scheduling

**The first three registers** of every scheduled-commands structure:

| Register | Holds |
|---|---|
| **SCHEDULE_CAPABILITIES** | **CLOCK_RESOLUTION** (timer ticks per 1 ms, read-only, set by the implementer); whether "every N-th opportunity" is supported (**MAX_N_TICKS**, 1 ≤ N ≤ 256) |
| (layout register) | **SCHED_HANDLER** (handler type; 0 = implementer-defined), plus the layout of the remaining registers |
| **SCHEDULE_CONFIG** | **R/S**, **TICK_TIME** (and other per-instance controls) |

Handler-specific registers follow.

**Ticks and the horizon:**

- The logic counts **tick intervals 0, 1, 2 … up to 31**, then wraps. The set of supported
  intervals is the **tick horizon**: **minimum 8, recommended 32**. Mask bits beyond the
  supported count are **read-only 0** (e.g. with 20 intervals, SCHEDULE_MASK[19:0] are writable
  and [31:20] are fixed at 0).
- Each **entity** has a 32-bit **SCHEDULE_MASK**: bit i = 1 means "run in tick interval i".

| Handler | The entity is | Mask register |
|---|---|---|
| 1 | **each table entry** (one command), independently. Disable an entry with **mask = 0**. | SCHEDULE_TABLE_##_MASK |
| 2 | **the whole sequence**, run over all configured targets | SCHEDULE_SEQ_MASK |
| 3 | **the whole schedule buffer** | SCHEDULE_BUF_MASK |

**TICK_TIME from CLOCK_RESOLUTION:**

| TICK_TIME | Tick interval |
|---|---|
| CLOCK_RESOLUTION (**reset default**) | **1 ms** |
| CLOCK_RESOLUTION / 2 | 500 µs |
| CLOCK_RESOLUTION × 3 | 3 ms |

With R/S = 1, the timer runs through the intervals at TICK_TIME each, runs the entities whose mask
bit is set, and repeats.

**Collisions:** several entities can fall in the same interval, within one instance or across
instances (same TICK_TIME and interval, or different TICK_TIMEs that happen to coincide).
**Priority:**

1. **Handler Type 1** entries first, in **ascending entry order**;
2. then **Type 2/3 instances in ascending instance ID** (**HT2_INST_ID** / **HT3_INST_ID** in
   SCHEDULE_LAYOUT; IDs are unique).

**Execution rules:**

- All entities due in an interval are attempted, **starting as soon as the interval begins**.
- They **wait** if the bus logic is busy with a command from the current context (PIO queue or DMA
  ring) or an **IBI**. **A TOC = 0 sequence or an ongoing IBI is never interrupted.**
- If they finish early, the controller **goes back to queued commands** from the current context.
- **If a new interval starts before the previous interval's entities finish, the new interval is
  skipped** and an interrupt is raised.

**Causes of missed ticks:** too many commands for a short interval; long transfers; slow
transfers; PIO clock stalls from data under/overflow; IBI queue/ring overflow stalls (the host
not draining in time); long TOC = 0 sequences in the current context.

**Example** (TICK_TIME = 5 ms):

| Time | Event |
|---|---|
| T+0 | interval 1 starts; bus idle → run → finished at T+3 |
| T+5 | interval 2 starts, but the bus is busy (IBI or queued sequence) |
| T+8 | bus free → interval 2's entities start (**not missed**, so no interrupt) |
| T+10 | interval 3 starts; **still busy with interval 2** → **interval 3 skipped, interrupt** |
| T+12 | interval 2's work ends |
| T+15 | interval 4 starts → runs normally |

Interval 2 would have fitted in its 5 ms if the bus had been idle at T+5: the delay pushed it into
interval 3. (For Type 3, a buffer not run because **SCHEDULE_BUF_CONFIG.EXECUTED = 1** is **not**
a missed tick.)

**Reporting:** **INTR_STATUS.SCHED_CMD_MISSED_TICK_STAT**. Optionally the debug register
**SCHED_CMDS_DEBUG** (H10 §7.7.7.5) records **which** interval was missed.

> **Sizing rule.** Worst-case work per interval (bus time of all due entities) + the longest
> IBI + the longest TOC = 0 sequence you allow in the normal queue must be under TICK_TIME,
> or you'll miss ticks under load. Spread entities across intervals with the masks
> (e.g. accelerometer on even ticks, gyro on odd) rather than stacking them.

### 6.16.2 Handler Type 1: Simple Table

- A **Schedule Table** of **up to 16 entries** in registers (H10 §7.7.8). Each entry: schedule
  registers (**SCHEDULE mask**, **N_TICKS**) + **one Command Descriptor** (2 DWORDs).
- Allowed commands:
  - **reads**, with restrictions (regular data transfer or combo transfer). **Read data goes to the
    IBI port (PIO) or an IBI ring pair (DMA): always bundle 0 for Type 1.**
  - **writes: immediate only** (data inside the command).
- Run **at the programmed time or as soon as possible after**. **Not interleaved** with normal queue
  or ring servicing for that tick.
- Horizon 32 ticks (unless limited). Optional **every N-th opportunity** (N ≤ 256) stretches it: with
  1 ms ticks the spec quotes **8160 ms** (32 × 256 is actually 8192; 8160 = 32 × 255).
- Structure: SCHEDULE_CAPABILITIES (MAX_N_TICKS, MAX_COUNT, CLOCK_RESOLUTION) →
  **SCHEDULE_TABLE_LAYOUT** (SCHED_HANDLER, ENTRY_SIZE, ENTRY_BASE_OFFSET) → SCHEDULE_CONFIG
  (COUNT, TICK_TIME, R/S) → entries `[SCHEDULE mask][N_TICKS config][CmdDesc DW0][CmdDesc DW1]` ×
  N.
- **At most one Type 1 structure**, one command per entry. For longer sequences use Type 2 or 3.

> **Typical use.** Entry 0: read 6 bytes of accelerometer data every tick. Entry 1: read the
> temperature every 32nd tick (mask = bit 0 only). Results arrive as IBI-style descriptors
> in bundle 0's IBI ring, so the driver handles them in its IBI path.

### 6.16.3 Handler Type 2: Command Sequence

- A **Schedule Sequence** register set: **up to 8 Command Descriptors** run as a sequence, **for one
  or more targets** (up to 16 target slots) (H10 §7.7.9).
- Same command rules: restricted reads; **immediate writes only**. Read data goes to the IBI port
  (PIO) or **a bundle chosen by the driver** (**BUNDLE_ID**) in DMA.
- On time or as soon as possible; not interleaved. **With several targets, the whole sequence runs
  once per target, back to back**, until all targets are done.
- Horizon and N-th options as for Type 1.
- Structure: SCHEDULE_CAPABILITIES → **SCHEDULE_LAYOUT** (SCHED_HANDLER, **HT2_INST_ID**,
  **CMD_SEQ_LENGTH**, SEQ_BASE_OFFSET) → SCHEDULE_CONFIG (TICK_TIME, R/S) → **SCHEDULE_SEQ_MASK**
  → **SCHEDULE_SEQ_CONFIG** (**TARGET_MASK**, BUNDLE_ID, N_TICKS) → **SCHEDULE_SEQ_TARGETS_00…03**
  (TARGET_0…TARGET_15, one byte each: which device each slot refers to) → the command descriptor
  array (size given by CMD_SEQ_LENGTH, **at least 2**).
- **Shorter sequence than the array?** Write **CMD_ATTR = 0x7** in the unused descriptors, which
  marks the end of the sequence.
- **Several Type 2 structures** are allowed (different sequences for different target sets).

> **Typical use.** "For each of 6 identical sensors: write the trigger register, then read 12
> bytes", every 4 ms. One sequence (2 commands), TARGET_MASK selecting 6 slots, mask = every
> 4th tick.

### 6.16.4 Handler Type 3: Schedule Buffer

- A **Schedule Buffer in host memory**: an array of **up to 255 Transfer Descriptors** (H11 §8.3),
  each with a Command Descriptor, run **in order** (H10 §7.7.10).
- **Needs DMA access to host memory**, but **DMA mode itself isn't required**. If the controller
  supports DMA mode, **Type 3 is the recommended handler**.
- The driver allocates enough memory for **TRANSFER_COUNT** descriptors (SCHEDULE_BUF_CONFIG).
- Allowed commands: restricted reads (regular, combo) and **any write**.
  - **Reads:** data to the IBI queue (PIO), an IBI ring pair (DMA; the driver chooses the bundle),
    **or straight into the descriptor's data buffer** (pre-allocated memory with a valid address).
  - **Writes:** immediate, **or from the data buffer** in host memory.
- On time or as soon as possible, not interleaved. **Runs until the end of the buffer or a command
  marking the end.**
- Horizon and N-th options as above.
- Structure: SCHEDULE_CAPABILITIES → SCHEDULE_LAYOUT (SCHED_HANDLER, **HT3_INST_ID**,
  BUF_BASE_OFFSET) → SCHEDULE_CONFIG → **SCHEDULE_BUF_MASK** → **SCHEDULE_BUF_CONFIG**
  (**TRANSFER_COUNT**, BUNDLE_ID, N_TICKS, **EXECUTED**) → **SCHEDULE_BUF_DESCR** (**BLOCK_SIZE
  or LIST_SIZE**: a contiguous buffer or a **scatter-gather list**, H2 §6.2.1) →
  **SCHEDULE_BUF_BASE_LO/HI**.
- Fewer descriptors than allocated? **CMD_ATTR = 0x7** on the unused ones.
- **Several Type 3 structures** are allowed (different buffers for different target sets).

> **Choosing a handler.**
>
> | Need | Use |
> |---|---|
> | a few independent periodic reads or writes, no DMA | Type 1 |
> | the same short recipe on many identical targets | Type 2 |
> | long sequences, large payloads, results straight into memory | Type 3 |

## Check yourself

1. CLOCK_RESOLUTION reads 24 000. What TICK_TIME gives a 250 µs tick?
2. A Type 1 entry and a Type 3 instance are both due in tick 5. Which runs first?
3. Why must the MUX never switch to scheduled commands in the middle of a TOC = 0 sequence?
4. A Type 2 sequence has 3 real commands and an 8-entry array. What does the driver write in the
   other 5?
