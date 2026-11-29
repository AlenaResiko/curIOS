const countdown = document.querySelector("#countdown");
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
    stopButton.textContent = "Focus session ended — go back";
    stopButton.dataset.ended = "true";
    return;
  }

  const remainingSeconds = Math.max(0, Math.ceil((data.active.phaseEndsAt - Date.now()) / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  countdown.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  tasksList.replaceChildren();
  const openTasks = data.tasks.filter((task) => !task.done).slice(0, 5);
  tasksSection.hidden = openTasks.length === 0;
  for (const task of openTasks) {
    const item = document.createElement("li");
    item.textContent = task.text;
    tasksList.append(item);
  }

  if (remainingSeconds === 0) refresh();
}

async function refresh() {
  try {
    data = await send("GET_STATE");
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
  }
}

stopButton.addEventListener("click", async () => {
  if (stopButton.dataset.ended === "true") {
    history.back();
    return;
  }

  stopButton.disabled = true;
  try {
    data = await send("STOP_SESSION");
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
    stopButton.disabled = false;
  }
});

refresh();
window.setInterval(render, 1000);
