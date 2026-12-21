# Game Boy Architecture – SameBoy

## 1. Introduction
- What is the Game Boy?
- What is SameBoy?
- What does this document explain?
- Mention the SameBoy repository and the pinned commit hash you inspected.

## 2. Memory Map and System Bus
### 2.1 Memory Map
Explain the purpose of these address ranges:
- `0x0000–0x3FFF` – Fixed ROM bank
- `0x4000–0x7FFF` – Switchable ROM bank
- `0x8000–0x9FFF` – Video RAM (VRAM)
- `0xA000–0xBFFF` – External RAM
- `0xC000–0xDFFF` – Work RAM (WRAM)
- `0xE000–0xFDFF` – Echo RAM
- `0xFE00–0xFE9F` – Object Attribute Memory (OAM)
- `0xFEA0–0xFEFF` – Unusable memory
- `0xFF00–0xFF7F` – I/O registers
- `0xFF80–0xFFFE` – High RAM (HRAM)
- `0xFFFF` – Interrupt Enable register

### 2.2 Memory Access
Explain how the emulator handles memory reads and writes. Inspect `GB_read_memory` and `GB_write_memory`.

### 2.3 Memory Bank Controllers
Explain MBC1, MBC3 and MBC5, and why ROM/RAM bank switching is needed.

## 3. CPU Architecture
### 3.1 CPU Registers
Explain the registers:
- AF, BC, DE, HL
- Stack Pointer (SP)
- Program Counter (PC)

### 3.2 Interrupt Handling
Explain the five interrupts:
- VBlank
- LCD STAT
- Timer
- Serial
- Joypad

Mention IME, IE and IF.

### 3.3 CPU Timing
Explain the difference between a T-cycle and an M-cycle.

## 4. Picture Processing Unit (PPU)
### 4.1 Scanlines
Explain LY values and visible/VBlank scanlines.

### 4.2 PPU Modes
Explain all four modes:
- Mode 0 – HBlank
- Mode 1 – VBlank
- Mode 2 – OAM Search
- Mode 3 – Drawing/Transfer

### 4.3 Rendering
Explain:
- Background and window tiles
- Sprite rendering
- Pixel FIFO
- Framebuffer

## 5. Audio Processing Unit (APU)
Explain the four audio channels:
1. Pulse Channel 1
2. Pulse Channel 2
3. Wave Channel
4. Noise Channel

Also explain the frame sequencer.

## 6. Joypad Input
Explain:
- Joypad register (`0xFF00`)
- Button groups
- How button presses are detected
- Joypad interrupts

## 7. Overall Emulation Flow
Explain how CPU instructions, memory access, PPU, APU and joypad input work together during emulation.

## 8. Source Files Inspected
List the actual SameBoy source files you inspected and briefly explain what each one contains.

## 9. References
- SameBoy GitHub repository: https://github.com/LIJI32/SameBoy
- Pan Docs: https://gbdev.io/pandocs/
- Any additional sources you actually used