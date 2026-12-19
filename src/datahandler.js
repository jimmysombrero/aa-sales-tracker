import fs from 'node:fs/promises';

class DataHandler {
    constructor(filePath, items) {
        this.filePath = filePath;
        this.items = items;
        this.timeout = undefined;
        this.pending = undefined;
    }

    async load() {
        let counts = {};
        //retrieve counts from storage
        try {
            await fs.access(this.filePath, fs.constants.F_OK);

            const data = await fs.readFile(this.filePath, 'utf8');
            const stored = JSON.parse(data);

            for (const item of this.items) {
                const value = stored?.[item];
                if (typeof value === "string") counts[item] = value;
                else if (typeof value === "number" && Number.isFinite(value)) counts[item] = value;
                else if (Array.isArray(value)) counts[item] = value;
            }

            return counts;
        } catch (error) {
            console.log(error);

            return counts;
        }
    }

    async save(data) {
        try {
            const jsonString = JSON.stringify(data, null, 2);
            const tempPath = `${this.filePath}.tmp`;
            await fs.writeFile(tempPath, jsonString, { encoding: 'utf8' });
            await fs.rename(tempPath, this.filePath);
        } catch (error) {
            console.log("Couldn't save data.", error);
        }
    }

    saveData(data) {
        clearTimeout(this.timeout);

        this.pending = data;

        this.timeout = setTimeout(() => {
            this.flush();
        }, 500);
    }

    async flush() {
        clearTimeout(this.timeout);

        if (this.pending === undefined) return;

        const data = this.pending;
        this.pending = undefined;

        await this.save(data);
    }
}

export { DataHandler };