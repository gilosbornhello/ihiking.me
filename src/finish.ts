// Tells a route that was really played from start to end from one that was dragged,
// reloaded or restored to its end. Pausing is fine. Each full run counts once.
export class Finish {
  private running = false
  play(progress: number) {
    if (progress === 0) this.running = true
  }
  // Any jump along the route, a new route or a lost view.
  jump() {
    this.running = false
  }
  reached(progress: number) {
    if (progress < 1 || !this.running) return false
    this.running = false
    return true
  }
}
