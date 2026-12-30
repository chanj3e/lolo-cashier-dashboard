Customer app goes here.

Drop the app's files in this folder (index.html is the entry point).
The server serves it at /lolo-app/ on the same origin, and the app can post
orders to /api/orders with no extra configuration.

  /lolo-app/     -> index.html
  /lolo-app      -> redirects to /lolo-app/
  any other file -> served with the right content type
