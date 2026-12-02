// Runs the facilitator, sponsored by the `sponsor` wallet.
//
//   pnpm facilitator            listens on FACILITATOR_PORT, default 4020
import { connectTestnet, loadWallet } from "@concordify/core"
import { createFacilitator, facilitatorApp } from "./index"

const port = Number(process.env.FACILITATOR_PORT ?? 4020)
await connectTestnet() // refuses to start against anything but testnet
const sponsor = await loadWallet(process.env.FACILITATOR_WALLET ?? "sponsor")
const app = facilitatorApp(createFacilitator({ sponsor }))
app.listen(port, () => console.log(`facilitator on http://localhost:${port}, sponsor ${sponsor.address.address}`))
