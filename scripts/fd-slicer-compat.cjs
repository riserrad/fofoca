// Workaround for Node.js >= 24.16 / >= 26.1 compatibility with legacy fd-slicer@1.1.0
// (only used if node_modules was installed before the yauzl >= 3.3.1 override in package.json).
// fd-slicer@1.1.0 assigned `this.destroyed = true` before `this.push(null)` and overrode
// `Readable.prototype.destroy`, conflicting with Node's modern stream lifecycle.
const fs = require('node:fs')
const { Readable } = require('node:stream')

try {
  const fdSlicer = require('fd-slicer')
  if (fdSlicer?.FdSlicer?.prototype) {
    fdSlicer.FdSlicer.prototype.createReadStream = function createCompatReadStream(options = {}) {
      const context = this
      context.ref()
      let pos = options.start || 0
      const endOffset = options.end
      let ended = false
      let unreffed = false

      const unrefOnce = () => {
        if (!unreffed) {
          unreffed = true
          context.unref()
        }
      }

      return new Readable({
        highWaterMark: options.highWaterMark,
        read(n) {
          if (ended) {
            return
          }
          let toRead = n
          if (endOffset != null) {
            toRead = Math.min(toRead, endOffset - pos)
          }
          if (toRead <= 0) {
            ended = true
            this.push(null)
            unrefOnce()
            return
          }
          context.pend.go((cb) => {
            if (ended || this.destroyed) {
              cb()
              return
            }
            const buffer = Buffer.allocUnsafe(toRead)
            fs.read(context.fd, buffer, 0, toRead, pos, (err, bytesRead) => {
              if (err) {
                this.destroy(err)
              } else if (bytesRead === 0) {
                ended = true
                this.push(null)
                unrefOnce()
              } else {
                pos += bytesRead
                this.push(buffer.subarray(0, bytesRead))
              }
              cb()
            })
          })
        },
        destroy(err, cb) {
          ended = true
          unrefOnce()
          cb(err)
        }
      })
    }
  }
} catch {
  // fd-slicer is not present when yauzl >= 3.3.1 override is installed — safe no-op.
}
