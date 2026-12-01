# Focus Period

A small, private Chrome extension for timed focus sessions. During a focus period it blocks the domains you choose, then automatically makes them available during each break.

## Install locally

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** in the upper-right corner.
3. Click **Load unpacked**.
4. Select this `curIOS` folder.
5. Pin **Focus Period** from Chrome's extensions menu.

Chrome may show a broad site-access warning because the extension needs to redirect navigation to whichever domains you configure. It does not send or receive network data of its own. Settings, tasks, and the latest 500 focus records are stored only with `chrome.storage.local` in your Chrome profile.

## Use it

1. Open the extension and use the gear to set focus/break durations and blocked domains.
   Use **Open full dashboard** for the full-page timer, task, settings, and history view.
   Select **No social** to enable the bundled social-media block list. Use **Edit** to rename the list or change its domains, then save the settings.
2. Add a short task checklist.
3. Click **Start focus**.
4. Blocked domains redirect to a focus page until the break begins.
5. Use **Pause** to freeze the timer and temporarily make focus-session sites available. Use **Continue** to resume from the same remaining time, or **End session** to finish the cycle completely.

The full dashboard also includes an editable **Always off** list. Domains in this list remain blocked during focus, breaks, pauses, and stopped sessions. Its dashboard-only master switch applies immediately when you need temporary access.

The extension continues alternating between focus and break periods until stopped. Changes made in this folder require clicking the refresh icon for the extension on `chrome://extensions`.

Each history row has its own remove button, while **Clear** removes the complete history list.
The full dashboard also groups recorded focus minutes by day in a navigable monthly calendar. Day colors move continuously from grey at zero minutes to turquoise at 10 focused hours; totals above 10 hours use the same maximum color.

The dashboard is also available by right-clicking the extension, choosing **Manage extension**, and opening **Extension options**.
