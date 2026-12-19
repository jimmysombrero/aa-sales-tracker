import dotenv from 'dotenv';
import { DataHandler } from './datahandler.js'

dotenv.config({ quiet: true })

const ITEMS = ['prizePool', 'ticketsRemaining', 'currentWinner', 'tickets'];
const FILEPATH = '/mnt/data/lottery';
const MAX_TICKETS = 100;

class TicketTracker {
    constructor() {
        this.prizePool = 0;
        this.ticketsRemaining = 28;
        this.dataHandler = new DataHandler(FILEPATH, ITEMS);
        this.currentWinner = null;
        this.tickets = [];

        this.ready = this.loadData();
    }

    async loadData() {
        this.lotteryData = await this.dataHandler.load();

        const { prizePool, ticketsRemaining, currentWinner, tickets } = this.lotteryData;

        if (typeof prizePool === "number" && Number.isFinite(prizePool)) this.prizePool = prizePool;
        if (typeof ticketsRemaining === "number" && Number.isFinite(ticketsRemaining)) this.ticketsRemaining = ticketsRemaining;
        if (typeof currentWinner === "string") this.currentWinner = currentWinner;
        if (Array.isArray(tickets)) {
            this.tickets = tickets.filter(ticket =>
                ticket && Number.isFinite(ticket.value) && typeof ticket.user === "string"
            );
        }
    }

    getReply() {
        const winner = this.getTopTicketUser();
        const parts = [];

        if (winner) {
            parts.push(`Current Lottery Winner: ${winner}`, `Current Prize Pool: ${this.prizePool}`);
        } else {
            parts.push("There is no current lottery winner.");
        }

        if (this.ticketsRemaining < 1) {
            parts.push("There are no tickets remaining.");
        }

        return parts.join(" | ");
    }

    getTopTicketUser() {
        if (!Array.isArray(this.tickets) || this.tickets.length === 0) {
            return this.currentWinner ?? "";
        }

        const user = this.tickets.reduce((top, ticket) =>
            ticket.value > top.value ? ticket : top
        ).user;

        return user;
    }

    addTicket(amount, user) {
        if (this.tickets.length >= MAX_TICKETS) {
            return;
        }

        const ticket = {
            value: amount,
            user: user
        };

        this.prizePool += amount;

        this.ticketsRemaining -= 1;

        this.tickets.push(ticket);

        this.currentWinner = this.getTopTicketUser();

        this.dataHandler.saveData({
            prizePool: this.prizePool,
            ticketsRemaining: this.ticketsRemaining,
            currentWinner: this.currentWinner,
            tickets: this.tickets,
        });
    }
}

export { TicketTracker };