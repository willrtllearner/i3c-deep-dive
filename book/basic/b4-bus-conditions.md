# B4 · Bus conditions and activity states

I3C Basic v1.2 §4.3.3. Who keeps the lines high when nobody drives them, and the
three quiet-bus conditions that give targets permission to speak.

## 4.3.3 Bus conditions

Two electrical structures (open-drain pull-up and high-keeper) and three inactive
conditions (**Bus Free**, **Bus Available**, **Bus Idle**). They nest: every Bus
Idle is also Bus Available, and every Bus Available is also Bus Free.

### 4.3.3.1 Open-drain pull-up and high-keeper

**Open-drain pull-up (controller's job).** The controller must provide an
"active open-drain class" pull-up and engage it whenever the bus runs open
drain. It can be a resistor to VDD, a resistor fed from a current source, or
anything else that is **strong enough** for SDA to rise within trDA, and **weak
enough** that a target with the minimum IOL driver can still pull SDA low within
trDA.

**High-keeper (bus requirement).** A weak keeper is also required. It holds a
line high across handoffs (controller ↔ target) and makes "parked high" states
possible, such as a read T-bit = 1 that the controller may then abort by pulling
low. Sizing has two sides:

- strong enough to beat the **sum of all leakage** on the bus;
- weak enough that a minimum-IOL target can pull the line low within **tDIG_L
  min**.

**Who provides it.** The controller *may* provide the keeper; if it does, it
must also let software **disable** it (it might be too weak for the leakage, or
the bus too long). The same pull-up device may do both jobs. Either way, the
controller should switch SCL and SDA independently between three states:

| State | Used when |
|---|---|
| no pull-up (high-Z) | e.g. the line is being actively driven push-pull |
| high-keeper | handoffs, parked bus, push-pull phases with release |
| open-drain pull-up | open-drain phases: arbitration, ACK, DAA |

If the controller can't provide adequate keepers on SDA and SCL, the system
designer must add them externally (passive resistors, or active bus keepers that
turn off below a threshold).

**Power trick.** In an open-drain bit where SDA is already high coming into the
SCL fall, the controller may leave the strong pull-up off and rely on the
keeper. If a target then pulls low, it fights only the weak keeper, which saves
power.

> **RTL note.** That means your SDA pad needs at least `oe`, `o` and a 2-bit
> pull-up select, not just a single `pu_en`. Model the keeper as a weak pull
> (`tri1` / `pullup` in simulation, as the reference testbench does) and the
> strong pull-up separately if you want to check rise times.

### 4.3.3.2 Bus condition timing

After a STOP, three timers decide who may start the next frame:

| Condition | Lines high for at least | Then allowed |
|---|---|---|
| **Bus Free** | tCAS (38.4 ns) on a pure bus; tBUF on a mixed bus (1.3 µs with Fm devices, 0.5 µs with only Fm+) | the controller may send START |
| **Bus Available** | Bus Free sustained for **tAVAL = 1 µs** | a target may pull SDA low: START request for IBI or CR |
| **Bus Idle** | **tIDLE = 200 µs**, both lines high | a Hot-Joining device may request |

A device that wakes up (Hot-Join) can start measuring Bus Idle at any moment:
it doesn't need to have seen a STOP. Two continuous highs for 200 µs is all it
needs.

#### 4.3.3.2.1 Bus Free condition

The minimum gap between STOP and the next START: **tCAS** on a pure bus, **tBUF**
on a mixed bus, where tBUF depends on whether Fm or Fm+ I2C devices are present.

#### 4.3.3.2.2 Bus Available condition

Bus Free held for at least **tAVAL**. Only after this may a target make a START
request (IBI, Controller Role Request). On a mixed bus with Fm devices, tAVAL is
300 ns shorter than Fm's tBUF (Table 49, note 7).

#### 4.3.3.2.3 Bus Idle condition

SDA and SCL both high for at least **tIDLE**. It exists so that Hot-Join (a device
appearing on a live bus) only happens when the bus is genuinely quiet.

> **RTL note.** These timers run when SCL is *not* toggling, so a target
> clocked only from SCL can't measure them. It needs some free-running clock
> (an RC oscillator is fine: the limits are minimums). The reference target uses
> its system clock (`bus_avail` / `bus_idle` in `rtl/i3c_cond_det.sv`, lab 03).

> **Pitfall.** Bus Available only allows the *request*. After a target pulls
> SDA low, the controller must start clocking within tCAS, and tCAS max depends
> on the activity state (next section). A controller that services requests
> from a slow CPU interrupt must be set to an activity state whose tCAS max it
> can actually meet.

### 4.3.3.3 Activity states

Four hints tell targets how busy the bus will be:

| Activity state | Interval | CCC | tCAS max |
|---|---|---|---|
| 0 | 1 µs | ENTAS0 | 1 µs |
| 1 | 100 µs | ENTAS1 | 100 µs |
| 2 | 2 ms | ENTAS2 | 2 ms |
| 3 | 50 ms | ENTAS3 | 50 ms |

What they mean:

- **A hint** about how long until the controller next addresses this target, and
  how long the controller may take to answer the target's SDA-low request.
- Each ENTASx has broadcast and direct forms; the controller may change state at
  any time.
- Targets may use the hint for power modes, FIFO thresholds, timestamp clocks,
  etc., and **may ignore ENTASx entirely**. A target that doesn't support them
  must assume the ENTAS3 value: **tCAS max = 50 ms**.
- **It is an agreement:** a target may NACK accesses that arrive sooner than the
  advertised interval (for example 1 ms after ENTAS2), and will ACK when the
  controller retries after it has woken. So a target **must wake on any bus
  activity**, or on matching 7E and its own address.
- tCAS max is a worst case only. It says nothing about whether the controller
  will ACK the IBI, nor when it will read follow-up data: that's a private
  contract.
- Activity states are not a power-management API. If the device has real power
  modes or FIFO thresholds, the controller should use those.

## Check yourself

1. On a mixed bus with one Fm device, the controller wants to send a START 600 ns
   after a STOP. Legal? What if all I2C devices are Fm+?
2. A target in ENTAS3 pulls SDA low. The controller's firmware needs 3 ms to
   react. Is that compliant? What about in ENTAS1?
3. Why must a high-keeper be *weak*? Give the failure if it is too strong, and
   the one if it is too weak.
