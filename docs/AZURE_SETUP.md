# Azure voice: setup (step 3)

What it gives: a natural Dutch voice (Azure neural, Netherlands) for every word and example sentence, also offline.
Cost: the free tier (F0) gives 500,000 characters a month; the whole A1 pack is about 11,000. So free.

## What you do (about 10 minutes)
1. Go to portal.azure.com and sign in with a personal Microsoft account (the university account is blocked from Azure). A new account asks for a card to verify; the free tier is not charged.
2. Search "Speech service" and click Create:
   - Resource group: new, `language-learning`
   - Region: Sweden Central (West Europe refused new customers in Dec 2026; North Europe also works)
   - Name: anything, e.g. `dutch-voice`
   - Pricing tier: **Free F0**
3. Open the new resource, then "Keys and Endpoint". Copy **KEY 1** and the **Location/Region**.
4. On the laptop with the project, in PowerShell, run this and paste KEY 1 when asked. It writes `.azure_key` (in .gitignore, never uploaded):
   ```
   $k = Read-Host "Paste KEY 1"; Set-Content -Path "C:\Users\gilon001\source\repos\Dutch\.azure_key" -Value "KEY=$k`nREGION=swedencentral" -Encoding ascii
   ```
   Don't paste the key in the chat; the file is enough.

## What Claude does then
1. Makes a few samples with 3 Dutch voices (Fenna, Colette: female; Maarten: male) for you to pick one.
2. Runs `python -I scripts/make_audio.py` (about 45 minutes on the free tier: 20 requests a minute; it can stop and resume).
3. Listens to a sample, runs the tests (`node tests/audio.mjs`), deploys.

New words later: run the same script; it only makes the new ones and removes unused files.

## Translator (English for books)
The English under book sentences comes from Azure Translator through the Edge Function `translate`
(`supabase/functions/translate`). It needs its own key: Azure portal > Create a resource > Translator,
pricing tier Free F0 (2 million characters a month). Put its key and region in `.azure_key` as
`TRANSLATOR_KEY=...` and `TRANSLATOR_REGION=...`, then set them as function secrets
(`npx -y supabase secrets set --env-file <file with the two lines> --yes`, delete that file after).
Each chapter is translated once and kept with the book (and in the library).
