export type Speed = 0 | 1 | 5

export class Clock {
  private previous: number | undefined
  private remainder = 0
  private rate: Speed = 1
  private request = 0

  constructor(readonly hz: number, private tick: () => void, private render: (elapsed: number) => void) {}

  setSpeed(speed: Speed) {
    this.rate = speed
    this.remainder = 0
    this.previous = undefined
  }

  start() {
    if (this.request) return
    const frame = (now: number) => {
      const delta = Math.min(0.2, (now - (this.previous ?? now)) / 1000)
      this.previous = now
      this.remainder += delta * this.rate
      while (this.remainder >= 1 / this.hz) {
        this.tick()
        this.remainder -= 1 / this.hz
      }
      this.render(delta)
      this.request = requestAnimationFrame(frame)
    }
    this.request = requestAnimationFrame(frame)
  }

  stop() {
    cancelAnimationFrame(this.request)
    this.request = 0
    this.remainder = 0
    this.previous = undefined
  }
}
