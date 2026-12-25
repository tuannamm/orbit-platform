self.addEventListener("push", (event) => {
  let notification;
  try {
    notification = event.data.json().notification;
  } catch {
    /* Show the default even for invalid data. */
  }
  const { title = "Orbit", body = "Thông báo thử", tag, data } = notification ?? {};
  event.waitUntil(
    self.registration
      .showNotification(title, { body, tag, navigate: self.location.origin + "/settings" })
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
  event.waitUntil(self.clients.openWindow("/settings"));
});
