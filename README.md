## AA Sales Tracker

This is a small API written in javascript to service sales item and contest winner tracking for a Twitch stream.  

Data is loaded and kept in memory rather than constant filesystem reads.  Filesystem writes are metered so multiple write attempts at the same time don't interfere with each other.