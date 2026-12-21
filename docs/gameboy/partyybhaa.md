
# Game Boy Hardware Architecture

**Contributor:** @partyybhaa
**Emulator:** SameBoy v1.0.5
**Architecture:** DMG / CGB
**Commit:** ea667ad79aa28409f034b1fd6da7304e1844750d

## 1. System Bus and Memory Map

The Game Boy has a 16-bit address bus, providing a 64 KiB address space.

| Address | Region | Purpose |
|---|---|---|
| 0x0000–0x3FFF | ROM | Normally ROM bank 0 |
| 0x4000–0x7FFF | Switchable ROM | Cartridge bank selection |
| 0x8000–0x9FFF | VRAM | Graphics data |
| 0xA000–0xBFFF | External RAM | Cartridge RAM / RTC |
| 0xC000–0xDFFF | WRAM | Working memory |
| 0xE000–0xFDFF | Echo RAM | WRAM mirror |
| 0xFE00–0xFE9F | OAM | Sprite attributes |
| 0xFEA0–0xFEFF | Unusable | Restricted region |
| 0xFF00–0xFF7F | I/O | Hardware registers |
| 0xFF80–0xFFFE | HRAM | 127 bytes of high RAM |
| 0xFFFF | IE | Interrupt enable |

SameBoy uses dedicated memory handlers:

```c
read_map[addr >> 12](gb, addr);
write_map[addr >> 12](gb, addr, value);
```

The upper four address bits select one of sixteen 4 KiB regions.

`GB_read_memory()` and `GB_write_memory()` also handle DMA conflicts, callbacks and debugger watchpoints.

### Memory Bank Controllers

| MBC | Function |
|---|---|
| MBC1 | Combines lower five and upper two bank bits; supports ROM/RAM banking modes. |
| MBC3 | Uses seven ROM bank bits in standard cartridges and supports RTC on timer-equipped variants. |
| MBC5 | Uses nine ROM bank bits, supporting up to 512 banks (8 MiB). |

Writing to ROM control addresses can change bank settings through `write_mbc()`.

DMA transfers sprite data into OAM, with certain CPU memory accesses restricted during the transfer. SameBoy models this through `GB_dma_run()`.

**Sources:** `memory.c`, `mbc.c`.

**In simple terms:** The MBC works like a selector that lets the CPU access different sections of a large cartridge.

## 2. SM83 CPU and Timing

The SM83 is an 8-bit processor containing registers A, F, B, C, D, E, H and L, along with 16-bit PC and SP registers.

SameBoy uses a union to represent register pairs AF, BC, DE and HL.

The F register contains four flags:

- Z: Zero.
- N: Subtract.
- H: Half carry.
- C: Carry.

Instruction execution uses an opcode handler table:

```c
uint8_t opcode = cycle_read(gb, gb->pc++);
opcodes[opcode](gb, opcode);
```

One M-cycle equals four T-cycles. The DMG operates at 4.194304 MHz, while CGB double-speed mode operates at 8.388608 MHz.

`GB_advance_cycles()` advances emulated hardware timing.

### Interrupt Handling

IE enables interrupts, IF records requests, and IME controls servicing.

```c
uint8_t interrupt_queue =
    gb->interrupt_enable &
    gb->io_registers[GB_IO_IF] & 0x1F;
```

| Interrupt | Bit | Vector |
|---|---|---|
| VBlank | 0 | 0x0040 |
| LCD STAT | 1 | 0x0048 |
| Timer | 2 | 0x0050 |
| Serial | 3 | 0x0058 |
| Joypad | 4 | 0x0060 |

The CPU normally saves PC onto the stack, clears the selected interrupt request, disables IME and jumps to the highest-priority pending interrupt vector.

**Sources:** `gb.h`, `sm83_cpu.c`, `timing.c`.

**In simple terms:** The CPU executes instructions, while interrupts notify it about hardware events.

## 3. Picture Processing Unit (PPU)

The PPU renders a 160 × 144 pixel display using 154 scanlines of 456 dots each, producing approximately 59.73 frames per second.

| Mode | Function |
|---|---|
| 0 | HBlank |
| 1 | VBlank, lines 144–153 |
| 2 | OAM scanning, normally 80 dots |
| 3 | Pixel rendering, variable duration |

Access to VRAM and OAM depends on the current PPU mode.

### Graphics Rendering

- Tiles contain 8 × 8 pixels and occupy 16 bytes using two bits per pixel.
- Tile maps occupy 0x9800–0x9BFF and 0x9C00–0x9FFF.
- SCX and SCY control background scrolling.
- WX and WY control window positioning.
- OAM stores 40 objects with four bytes per entry.
- Up to ten objects can be selected per scanline.

The pixel FIFO stores fetched graphics pixels temporarily. Background and object pixels are combined using transparency and priority rules before being converted into framebuffer output.

### SameBoy Implementation

- `fifo_overlay_object_row()` adds object pixels to the OAM FIFO.
- `render_pixel_if_possible()` handles progressive pixel rendering.
- `advance_fetcher_state_machine()` advances the graphics-fetching pipeline.

**Sources:** `Core/display.c`, lines 2016–2037, and `Core/memory.c`.

**In simple terms:** The PPU builds the screen line by line using reusable graphics tiles.

## 4. Audio Processing Unit (APU)

The Game Boy generates sound through four channels:

| Channel | Type |
|---|---|
| 1 | Pulse wave with frequency sweep |
| 2 | Pulse wave |
| 3 | Programmable wave using 32 four-bit samples |
| 4 | Noise generated using an LFSR |

The 512 Hz frame sequencer coordinates:

- Length counters: 256 Hz.
- Frequency sweep: 128 Hz.
- Volume envelopes: 64 Hz.

NR50 controls output volume, NR51 controls stereo routing and NR52 controls audio enable and channel status.

SameBoy combines individual channel outputs to generate audio samples.

### SameBoy Implementation

- `GB_apu_run()` advances audio processing.
- `GB_apu_div_event()` coordinates frame sequencer operations.
- `tick_square_envelope()` and `tick_noise_envelope()` update volume envelopes.
- `trigger_sweep_calculation()` handles frequency sweep calculations.

**Sources:** `Core/apu.c`, lines 571–885, `Core/apu.h` and `Core/timing.c`.

**In simple terms:** Four sound generators work together to produce music and sound effects.

## 5. Joypad Input

The joypad register P1 (`0xFF00`) uses active-low logic.

| Bit | Function |
|---|---|
| 5 | Action group selection |
| 4 | Directional group selection |
| 3 | Down / Start |
| 2 | Up / Select |
| 1 | Left / B |
| 0 | Right / A |

Bits 4 and 5 select button groups when cleared, while a zero in bits 0–3 represents a pressed input.

`GB_set_key_state()` updates button states. A falling edge on an input line can generate a joypad interrupt through bit 4 of IF.

**Sources:** `joypad.c`, `memory.c`.

**In simple terms:** The CPU selects a button group and checks which buttons are pressed.

## 6. Observations and Conclusion

The register pairs reminded me of the 8085 architecture studied in ECE. I also found the memory-handler tables and tile-based graphics system particularly interesting.

SameBoy demonstrates that accurate emulation requires both correct CPU instruction execution and synchronization between memory, graphics, audio and input hardware.


SameBoy coordinates hardware components through `GB_advance_cycles()`:

```c
GB_joypad_run(gb, cycles);
GB_apu_run(gb, false);
GB_display_run(gb, cycles, false);
```

This demonstrates how input, audio and graphics processing remain synchronized.

**Source:** `Core/timing.c`, lines 553–555.


## References

- [SameBoy pinned source](https://github.com/LIJI32/SameBoy/tree/ea667ad79aa28409f034b1fd6da7304e1844750d/Core)
- [Pan Docs](https://gbdev.io/pandocs/)
