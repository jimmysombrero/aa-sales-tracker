// Sales Counter — a Val.town HTTP val.
//
// StreamElements chat commands call this via $(customapi ...), which is
// GET-only, sends no headers, and posts the raw response body to chat
// (truncated at 400 bytes). So: mutations are GETs authorized by a ?key=
// query param, and every response is the exact chat message to post.
//
// Routes (all under /api, all require ?key=<SECRET>):
//   GET /api/sales?item=<item>&app=<platform>         -> sales totals (item optional)
//   GET /api/add?item=<item>&amount=<n>&app=<platform>       -> add to item sales
//   GET /api/remove?item=<item>&amount=<n>&app=<platform>    -> remove from item sales (floor 0)
//   GET /api/setSales?item=<item>&amount=<n>&app=<platform>  -> correction hatch for miscounts
//   GET /api/resetSales?app=<platform>                  -> all item sales to 0
//   GET /api/addWinner?winner=<w>&key=<SECRET>          -> add tip winner
//   GET /api/removeWinner?winner=<w>&key=<SECRET>       -> remove tip winner
//   GET /api/resetWinner?winner=<w>&key=<SECRET>        -> reset one winner
//   GET /api/resetWinners?key=<SECRET>                  -> reset all winners
//   GET /api/lottoStats?key=<SECRET>                    -> lottery status (winner, prize pool, tickets left)
//   GET /api/addLottoTicket?amount=<n>&ticketOwner=<user>&key=<SECRET> -> add lottery ticket
//
// Source of truth: widgets/tipwars/main.ts in the yt-tip-plugin repo.

import dotenv from 'dotenv';
import express from 'express';
import crypto from 'node:crypto';
import { SalesTracker, ITEMS } from './salestracker.js';
import { TipWinner, WINNERS } from './tipwinner.js';
import { TicketTracker } from './tickettracker.js';

const salesTracker = new SalesTracker();
const tipWinner = new TipWinner();
const ticketTracker = new TicketTracker();

dotenv.config({ quiet: true });

const app = express();
const apiRouter = express.Router();
const port = 3249;

if (!process.env.SALES_UPDATER_KEY) {
  console.error('Could not read API key.');
  process.exit(1);
}

const SECRET = process.env.SALES_UPDATER_KEY;

const PLATFORMS = ["twitch", "youtube"];

// Request state lives on res.locals, never at module scope. A module-level
// object gets overwritten by whichever request parses next, and these handlers
// read it after an await -- so they would reply with another request's values.

function fill(template, values) {
  return template.replace(
    /\{(\w+)\}/g,
    (m, name) => name in values ? String(values[name]) : String(0),
  );
}

// Every response is a chat body: 200 + text/plain. Twitch rejects
// non-200, and anything but text/plain gets mangled in chat.
function sendChat(res, message) {
  res.status(200).type("text/plain").send(message);
}

function checkApiKey(userKey) {
  if (typeof userKey !== 'string') {
    return false;
  }

  return crypto.timingSafeEqual(crypto.createHash('sha256').update(userKey).digest(), crypto.createHash('sha256').update(SECRET).digest());
}

//validate API key
//also get parse the platform, item and item amount
//all return values have to be 200 or twitch will reject the response
const parseSalesGetRequest = (req, res, next) => {
  const key = req.query['key'];

  if (checkApiKey(key) === false) {
    return sendChat(res, 'Could not validate API key.');
  }

  const sales = {
    product: req.query['item'],
    amount: Number(req.query['amount']),
    platform: req.query['app'],
  };
  const bypassChecks = (req.path === "/sales" || req.path === "/resetSales");

  //make sure the product is in the items array
  if ((bypassChecks === false && sales.product === undefined) ||
    (sales.product !== undefined && ITEMS.includes(sales.product) === false)) {
    return sendChat(res, "Item must be one of fireball | transfusion | waterhazard");
  }

  const something = req.query['amount'];
  //make sure amount is an integer between 0 and 100.
  //hopefully we don't sell more than 100 drinks at a time
  if ((bypassChecks === false && something === undefined) ||
    (something !== undefined && (Number.isInteger(sales.amount) === false || sales.amount < 0 || sales.amount > 100))) {
    return sendChat(res, "Amount must be an integer between 0 and 100.");
  }

  if (PLATFORMS.includes(sales.platform) === false) {
    return sendChat(res, "Platform must be one of twitch | youtube");
  }

  //publish only after every check passes, so a handler can't act on a
  //half-validated request
  res.locals.sales = sales;

  next();
}

const parseTipsWinner = (req, res, next) => {
  const key = req.query['key'];

  if (checkApiKey(key) === false) {
    return sendChat(res, 'Could not validate API key.');
  }

  const winner = req.query['winner'];

  const bypassChecks = (req.path === "/resetWinners" || req.path === "/winners") && winner === undefined;

  if (bypassChecks === false && WINNERS.includes(winner) === false) {
    return sendChat(res, "Winner must be one of twitch | youtube | golfers.");
  }

  res.locals.winner = winner;

  next();
}

const parseLottoData = (req, res, next) => {
  const key = req.query['key'];

  if (checkApiKey(key) === false) {
    return sendChat(res, 'Could not validate API key');
  }

  const bypassChecks = req.path === "/lottoStats";

  if (bypassChecks === false) {
    const prizeAmount = req.query['amount'];
    const amount = Number(prizeAmount);

    //lottery tickets only have whole dollar amounts so we don't need to bother with cents
    if (!Number.isInteger(amount) || amount < 0) {
      console.log('invalid prize amount ', prizeAmount);
      return sendChat(res, "Prize amount must be a non-negative integer.");
    }

    const user = req.query['ticketOwner'];

    const owner = typeof user === "string" ? user.trim() : "";

    if (owner.length < 4 || owner.length > 25) {
      return sendChat(res, "Ticket owner must be between 4 and 25 characters.");
    }

    res.locals.user = owner;
    res.locals.prizeAmount = amount;
  }

  next();
}

async function main() {
  app.get("/", (req, res) => {
    res.send("Nothing to see here!")
  });

  await Promise.all([salesTracker.ready, tipWinner.ready, ticketTracker.ready]);

  app.use("/api", apiRouter);

  app.listen(port, () => {
    console.log(`Sales tracker listening on port ${port}`);
  });

  apiRouter.get("/add", parseSalesGetRequest, async (req, res) => {
    const amountSold = await salesTracker.add(res.locals.sales);

    sendChat(res, salesTracker.getReply(res.locals.sales.platform, res.locals.sales.product, amountSold));
  });

  apiRouter.get("/remove", parseSalesGetRequest, async (req, res) => {
    const amountSold = await salesTracker.remove(res.locals.sales);

    sendChat(res, salesTracker.getReply(res.locals.sales.platform, res.locals.sales.product, amountSold));
  });

  apiRouter.get("/resetSales", parseSalesGetRequest, async (req, res) => {
    const data = await salesTracker.reset();
    const salesTemplate = salesTracker.getSalesTemplate(res.locals.sales.platform);

    sendChat(res, fill(salesTemplate, data));
  });

  apiRouter.get("/setSales", parseSalesGetRequest, async (req, res) => {
    const amountSold = await salesTracker.setSales(res.locals.sales);

    sendChat(res, salesTracker.getReply(res.locals.sales.platform, res.locals.sales.product, amountSold));
  });

  apiRouter.get("/sales", parseSalesGetRequest, async (req, res) => {
    let response;
    const salesTemplate = salesTracker.getSalesTemplate(res.locals.sales.platform);
    let soldAmount;
    let product = res.locals.sales.product;

    if (product === undefined) {
      soldAmount = await salesTracker.getTotalSalesCount();
      response = fill(salesTemplate, soldAmount);
    } else {
      soldAmount = await salesTracker.getProductSalesCount(product);
      response = salesTracker.getReply(res.locals.sales.platform, product, soldAmount);
    }

    sendChat(res, response);
  });

  apiRouter.get("/addWinner", parseTipsWinner, async (req, res) => {
    const winners = tipWinner.addWinner(res.locals.winner);

    sendChat(res, fill(tipWinner.getWinnerTemplate(), winners));
  });

  apiRouter.get("/removeWinner", parseTipsWinner, async (req, res) => {
    const winners = tipWinner.removeWinner(res.locals.winner);

    sendChat(res, fill(tipWinner.getWinnerTemplate(), winners));
  });

  apiRouter.get("/winners", parseTipsWinner, async (req, res) => {
    const winners = tipWinner.getWinners();

    sendChat(res, fill(tipWinner.getWinnerTemplate(), winners));
  });

  apiRouter.get("/resetWinner", parseTipsWinner, async (req, res) => {
    const winners = tipWinner.resetWinner(res.locals.winner);

    sendChat(res, fill(tipWinner.getWinnerTemplate(), winners));
  });

  apiRouter.get("/resetWinners", parseTipsWinner, async (req, res) => {
    const winners = tipWinner.resetWinners();

    sendChat(res, fill(tipWinner.getWinnerTemplate(), winners));
  });

  apiRouter.get("/lottoStats", parseLottoData, async (req, res) => {
    sendChat(res, ticketTracker.getReply());
  });

  apiRouter.get("/addLottoTicket", parseLottoData, async (req, res) => {
    ticketTracker.addTicket(res.locals.prizeAmount, res.locals.user);

    sendChat(res, ticketTracker.getReply());
  });
}

main().catch((error) => {
  console.error('Fatal error during startup.', error);
  process.exit(1);
});

const dataHandlers = [salesTracker.dataHandler, tipWinner.dataHandler, ticketTracker.dataHandler];

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    await Promise.all(dataHandlers.map(handler => handler.flush()));
    process.exit(0);
  });
}