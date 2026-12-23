// Browser wallet: connect, then sign typed data. Floorvote never asks the wallet for a transaction or an approval.
import { createWalletClient, custom, getAddress } from "viem";
const CHAIN_ID = 4663;
const providers = [];
addEventListener("eip6963:announceProvider", (e) => providers.push(e.detail));
dispatchEvent(new Event("eip6963:requestProvider"));
const eth = () => providers[0]?.provider || window.ethereum;
export const hasWallet = () => !!eth();
export async function connect() {
  const p = eth();
  if (!p) throw new Error("No browser wallet found. Open this page in your wallet's browser, or install one. You can still read every motion and verify every minutes file.");
  const [a] = await p.request({ method: "eth_requestAccounts" });
  const hex = "0x" + CHAIN_ID.toString(16);
  if (parseInt(await p.request({ method: "eth_chainId" }), 16) !== CHAIN_ID) {
    try { await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
    catch (e) {
      if (e.code !== 4902) throw e;
      await p.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex, chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robin.etherscan.io"] }] });
    }
  }
  p.on?.("accountsChanged", () => location.reload());
  return getAddress(a);
}
export async function signTyped(address, typed) {
  const w = createWalletClient({ account: address, transport: custom(eth()) });
  return w.signTypedData({ account: address, ...typed });
}
export const declined = (e) => e?.code === 4001 || /reject|denied/i.test(e?.message || "");
