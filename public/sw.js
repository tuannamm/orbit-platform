self.addEventListener("push", (event) => {
  let notification;
  try {
    notification = event.data.json().notification;
  } catch {
    /* Show the default even for invalid data. */
  }
  const { title = "Orbit", body = "Thông báo thử", tag, data } = notification ?? {};
  const target = notification?.navigate;
  const url = typeof target === "string" && target.startsWith(self.location.origin + "/")
    ? target : self.location.origin + "/preferences#reminders";
  event.waitUntil(
    self.registration
      .showNotification(title, { body, tag, navigate: url, data: { url } })
      .then(() => {
        if (data?.id && data.token)
          return fetch("/api/push/receipt", {
            method: "POST",
            credentials: "omit",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          }).catch(() => {});
      }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data?.url ?? "/preferences#reminders"));
});
