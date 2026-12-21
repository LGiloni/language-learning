# Azure voice: setup (step 3)

What it gives: a natural Dutch voice (Azure neural, Netherlands) for every word and example sentence, also offline.
Cost: the free tier (F0) gives 500,000 characters a month; the whole A1 pack is about 11,000. So free.

## What you do (about 10 minutes)
1. Go to portal.azure.com and sign in. A new account asks for a card to verify; the free tier is not charged.
2. Search "Speech service" and click Create:
   - Resource group: new, `language-learning`
   - Region: West Europe
   - Name: anything, e.g. `dutch-voice`
   - Pricing tier: **Free F0**
3. Open the new resource, then "Keys and Endpoint". Copy **KEY 1** and the **Location/Region**.
4. In the project folder, make a file called `.azure_key` (it is in .gitignore, never uploaded) with:
   ```
   KEY=paste-key-1-here
   REGION=westeurope
   ```
   Don't paste the key in the chat; the file is enough.

## What Claude does then
1. Makes a few samples with 3 Dutch voices (Fenna, Colette: female; Maarten: male) for you to pick one.
2. Runs `python -I scripts/make_audio.py` (about 45 minutes on the free tier: 20 requests a minute; it can stop and resume).
3. Listens to a sample, runs the tests (`node tests/audio.mjs`), deploys.

New words later: run the same script; it only makes the new ones and removes unused files.
