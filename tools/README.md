# Tools

`dive-sites.ts` renews the database of dive sites: see [data/dive-sites](../data/dive-sites/README.md).

`deploy.ts` is `npm run deploy`, with `photo-storage.ts`: see [Your own Bottom Time](../docs/deploying.md). `service-worker.ts` is part of
the build.

`sea-cells.ts` renews what the dive boat on the globe knows about the sea. How to run it is at its top.

## Get your dives out of SSI

`ssi-export.ts` saves your own SSI logbook to a file, which you can then choose on Bottom Time's import
page. Run it on your own computer. It reads your dives and the list of wildlife names, and changes nothing
at SSI.

**Before you run it:** SSI doesn't offer or support this. It uses the same address as SSI's phone app,
and nobody here has been able to check whether SSI's terms allow it, so have a look at them first. The
alternatives are the CSV download on the MySSI website, which has fewer details, and asking SSI for a
copy of your data.

1. Install [Node](https://nodejs.org) 22.22.2 or later.
2. Download [`ssi-export.ts`](ssi-export.ts) (the "Download raw file" button) and open a terminal in that
   folder.
3. Run it, and type your SSI email and password when asked:

   ```bash
   node ssi-export.ts
   ```

4. It saves a file called `ssi-export-` and the time, and says how many dives are in it. Check that number
   against the SSI app.

The password isn't shown, saved or sent anywhere but SSI. SSI's app sends it as part of the web address,
so this has to as well: use your own network, not a shared one that inspects traffic.

The file holds personal details. Don't attach it to an issue here, because this repository is public.
