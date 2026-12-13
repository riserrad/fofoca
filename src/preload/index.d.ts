import type { FofocaApi } from './index'

declare global {
  interface Window {
    fofoca: FofocaApi
  }
}
