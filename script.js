// script.js
// Minimal, robust frontend for Morvus AutoRaffle contract (no admin UI).
// - Connect wallet (MetaMask)
// - enterRaffle() (1 POL)
// - checkAndDraw() (callable by anyone after timer)
// - polling + event listeners for live status
// - contract address & ABI loaded from abi.json

const CONTRACT_ADDRESS = "0xDe0456437081cf1034a3B4DC9336B2859Aa31bF1";
let provider, signer, contractWrite;
let contractRead;
const RPC = "https://polygon-rpc.com/";

const $ = id => document.getElementById(id);
const STATUS = $("statusMsg");
const VRF = $("vrfStatus");

async function loadABI() {
  const res = await fetch("abi.json");
  return await res.json();
}

async function init() {
  try {
    const abi = await loadABI();
    contractRead = new ethers.Contract(CONTRACT_ADDRESS, abi, new ethers.providers.JsonRpcProvider(RPC));
    // initial read
    await refresh();
    // poll every 2s
    setInterval(refresh, 2000);
    // attach events if possible
    attachReadEvents();
    $("contractAddr").innerText = CONTRACT_ADDRESS;
  } catch (err) {
    console.error("init err", err);
    STATUS.innerText = "Failed initialize UI";
  }
}

function formatTime(s) {
  if (!s || s <= 0) return "—";
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}m ${sec}s`;
}

async function refresh() {
  try {
    const [count, pool, players, timeLeft, isRunning, recentWinner] = await Promise.all([
      contractRead.getPlayersCount(),
      contractRead.getPool(),
      contractRead.getPlayers(),
      contractRead.timeLeft(),
      contractRead.isTimerRunning(),
      contractRead.recentWinner()
    ]);

    $("playersCount").innerText = count.toString();
    $("pool").innerText = `${ethers.utils.formatEther(pool || "0")} POL`;
    $("playersList").innerText = players.length ? players.join("\\n") : "-";
    $("timeLeft").innerText = isRunning ? formatTime(timeLeft.toNumber()) : (timeLeft.toNumber() === 0 ? "—" : formatTime(timeLeft.toNumber()));
    $("recentWinner").innerText = (recentWinner && recentWinner !== "0x0000000000000000000000000000000000000000") ? recentWinner : "-";
    $("lastAction").innerText = new Date().toLocaleTimeString();
    // VRF status: check lastRequestId
    try {
      const lastReq = await contractRead.lastRequestId();
      VRF.innerText = (lastReq && lastReq.toString() !== "0") ? `Pending (#${lastReq})` : "Idle";
    } catch(e){ VRF.innerText = "—"; }
    STATUS.innerText = "";
  } catch (e) {
    console.error("refresh()", e);
    STATUS.innerText = "Error reading contract";
  }
}

function attachReadEvents(){
  try {
    const filters = contractRead.filters;
    // The ABI contains Named events (RequestedRandom, WinnerSelected, Entered, TimerStarted)
    contractRead.on(filters.Entered(), (player, playersCount) => {
      STATUS.innerText = `Entered: ${player}`;
      refresh();
    });
    contractRead.on(filters.TimerStarted(), (endTime) => {
      STATUS.innerText = `Timer started`;
      refresh();
    });
    contractRead.on(filters.RequestedRandom(), (requestId) => {
      STATUS.innerText = `VRF requested #${requestId}`;
      refresh();
    });
    contractRead.on(filters.WinnerSelected(), (winner, prize, cut) => {
      STATUS.innerText = `Winner: ${winner} — ${ethers.utils.formatEther(prize)} POL`;
      refresh();
    });
    contractRead.on(filters.RandomRequestFailed(), (reason) => {
      console.warn("VRF fail", reason);
      STATUS.innerText = "VRF request failed (see console)";
      refresh();
    });
  } catch (err) {
    console.warn("attachReadEvents", err);
  }
}

// Connect wallet (MetaMask)
$("connectBtn").addEventListener("click", async () => {
  try {
    if (!window.ethereum) { alert("Install MetaMask or compatible wallet"); return; }
    await ethereum.request({ method: "eth_requestAccounts" });
    provider = new ethers.providers.Web3Provider(window.ethereum);
    signer = provider.getSigner();
    const abi = await loadABI();
    contractWrite = new ethers.Contract(CONTRACT_ADDRESS, abi, signer);
    $("walletAddr").innerText = await signer.getAddress();
    STATUS.innerText = "Wallet connected";
  } catch (e) {
    console.error("connect", e);
    STATUS.innerText = parseError(e);
  }
});

// Enter raffle (1 POL)
$("enterBtn").addEventListener("click", async () => {
  try {
    if (!contractWrite) { STATUS.innerText = "Connect wallet first"; return; }
    $("enterBtn").disabled = true;
    const tx = await contractWrite.enterRaffle({ value: ethers.utils.parseEther("1") });
    STATUS.innerText = "Submitting entry...";
    await tx.wait();
    STATUS.innerText = "Entry successful";
    await refresh();
  } catch (e) {
    console.error("enterRaffle", e);
    STATUS.innerText = parseError(e);
  } finally {
    $("enterBtn").disabled = false;
  }
});

// Check & Draw (anyone can call after timer)
$("checkBtn").addEventListener("click", async () => {
  try {
    if (!contractWrite) { STATUS.innerText = "Connect wallet first"; return; }
    $("checkBtn").disabled = true;
    const tx = await contractWrite.checkAndDraw();
    STATUS.innerText = "Requesting draw...";
    await tx.wait();
    STATUS.innerText = "Draw requested";
    await refresh();
  } catch (e) {
    console.error("checkAndDraw", e);
    STATUS.innerText = parseError(e);
  } finally {
    $("checkBtn").disabled = false;
  }
});

$("refreshBtn").addEventListener("click", refresh);

// helper to parse RPC errors
function parseError(e){
  try {
    if (!e) return "Unknown error";
    if (e.error && e.error.message) return e.error.message;
    if (e.data && e.data.message) return e.data.message;
    if (e.message) return e.message;
    return JSON.stringify(e);
  } catch(_){ return "tx error"; }
}

window.addEventListener("load", init);
