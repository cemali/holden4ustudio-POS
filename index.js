var express = require("express"),
  http = require("http"), // nosemgrep: problem-based-packs.insecure-transport.js-node.using-http-server.using-http-server -- TLS terminates at the GKE Ingress
  app = require("express")(),
  server = http.createServer(app), // nosemgrep: problem-based-packs.insecure-transport.js-node.using-http-server.using-http-server -- TLS terminates at the GKE Ingress
  bodyParser = require("body-parser"),
  io = require("socket.io")(server),
  liveCart;
const PORT = process.env.PORT || 8001;

// Security headers + strict CORS (fixes the OWASP ZAP findings).
// Must run BEFORE any routes so every response gets the headers.
// To let another site call the API (e.g. a React dev server on :3000), start with:
//   CORS_ORIGINS=http://localhost:3000
const { applySecurity, notFound, errorHandler } = require("./middleware/security-headers");
applySecurity(app);

console.log("Real time POS running");
console.log("Server started");
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: false }));

app.get("/", function (req, res) {
  res.send(" Real time POS web app running.");
});
app.use("/api/inventory", require("./api/inventory"));
app.use("/api", require("./api/transactions"));

// After ALL routes: JSON 404 for unknown paths, then a JSON error handler (very last).
app.use(notFound);
app.use(errorHandler);

// Websocket logic for Live Cart
io.on("connection", function (socket) {
  socket.on("cart-transaction-complete", function () {
    socket.broadcast.emit("update-live-cart-display", {});
  });
  // on page load, show user current cart
  socket.on("live-cart-page-loaded", function () {
    socket.emit("update-live-cart-display", liveCart);
  });
  // when client connected, make client update live cart
  socket.emit("update-live-cart-display", liveCart);
  // when the cart data is updated by the POS
  socket.on("update-live-cart", function (cartData) {
    // keep track of it
    liveCart = cartData;
    // broadcast updated live cart to all websocket clients
    socket.broadcast.emit("update-live-cart-display", liveCart);
  });
});

server.listen(PORT, () => console.log(`Listening on port ${PORT}`));