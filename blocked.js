const countdown = document.querySelector("#countdown");
const pauseButton = document.querySelector("#pause-button");
const stopButton = document.querySelector("#stop-button");
const tasksSection = document.querySelector("#tasks-section");
const tasksList = document.querySelector("#tasks");
const errorMessage = document.querySelector("#error");
let data = null;

async function send(type) {
  const response = await chrome.runtime.sendMessage({ type });
  if (!response?.ok) throw new Error(response?.error || "Something went wrong.");
  return response.data;
}

function render() {
  if (!data?.active || data.active.phase !== "focus") {
    countdown.textContent = "00:00";
    pauseButton.textContent = "Focus session ended — go back";
    pauseButton.dataset.ended = "true";
    stopButton.hidden = true;
    return;
  }

  const paused = Boolean(data.active.paused);
  const remainingMs = paused
    ? data.active.remainingMs
    : data.active.phaseEndsAt - Date.now();
  const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  countdown.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  pauseButton.textContent = paused ? "Session paused — go back" : "Pause session";
  pauseButton.dataset.paused = paused ? "true" : "false";
  delete pauseButton.dataset.ended;
  stopButton.hidden = false;

  tasksList.replaceChildren();
  const openTasks = data.tasks.filter((task) => !task.done).slice(0, 5);
  tasksSection.hidden = openTasks.length === 0;
  for (const task of openTasks) {
    const item = document.createElement("li");
    item.textContent = task.text;
    tasksList.append(item);
  }

  if (!paused && remainingSeconds === 0) refresh();
}

async function refresh() {
  try {
    data = await send("GET_STATE");
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
  }
}

pauseButton.addEventListener("click", async () => {
  if (pauseButton.dataset.ended === "true" || pauseButton.dataset.paused === "true") {
    history.back();
    return;
  }

  pauseButton.disabled = true;
  try {
    data = await send("PAUSE_SESSION");
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
  } finally {
    pauseButton.disabled = false;
  }
});

stopButton.addEventListener("click", async () => {
  stopButton.disabled = true;
  try {
    data = await send("STOP_SESSION");
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
  } finally {
    stopButton.disabled = false;
  }
});

refresh();
window.setInterval(render, 1000);
