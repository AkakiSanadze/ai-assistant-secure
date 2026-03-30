/**
 * This script extracts YouTube transcripts by reading `window.ytInitialPlayerResponse` 
 * directly from the MAIN world context. It is robust and avoids Trusted Types CSP issues.
 */
async function extractYouTubeTranscriptWithRetry() {
    console.log("Starting transcript extraction via MAIN world direct access...");
    const POLLING_INTERVAL = 1000;
    const MAX_ATTEMPTS = 5;
    let attempts = 0;

    return new Promise((resolve) => {
        const tryExtract = async () => {
            attempts++;
            console.log(`Extraction attempt ${attempts}/${MAX_ATTEMPTS}`);
            
            try {
                const transcript = await getTranscriptDirectly();
                if (transcript) {
                    console.log("Transcript successfully extracted directly!");
                    resolve(transcript);
                    return true;
                }
            } catch (err) {
                console.error("Extraction error:", err);
            }

            if (attempts >= MAX_ATTEMPTS) {
                console.error("Max attempts reached. Transcript not found.");
                resolve(null);
                return true;
            }
            return false;
        };

        const executeStep = async () => {
            if (await tryExtract()) return;
            const intervalId = setInterval(async () => {
                if (await tryExtract()) {
                    clearInterval(intervalId);
                }
            }, POLLING_INTERVAL);
        };
        
        executeStep();
    });
}

async function getTranscriptDirectly() {
    let tracks = [];
    
    // Modern YouTube player response
    let playerRes = window.ytInitialPlayerResponse;
    
    // Sometimes in SPA navigation, it might be inside the app state
    if (!playerRes && window.ytplayermanger && window.ytplayermanger.getCurrentVideo) {
       playerRes = window.ytplayermanger.getCurrentVideo();
    }
    
    // Fallback if the object is still null for some reason
    if (!playerRes) {
        const scripts = document.querySelectorAll('script');
        for (let s of Array.from(scripts)) {
           if (s.textContent.includes('ytInitialPlayerResponse = ')) {
               const match = s.textContent.match(/ytInitialPlayerResponse\s*=\s*({.+?});/s);
               if (match) {
                   try { playerRes = JSON.parse(match[1]); } catch(e) {}
               }
               break;
           }
        }
    }

    if (playerRes && playerRes.captions && playerRes.captions.playerCaptionsTracklistRenderer) {
        tracks = playerRes.captions.playerCaptionsTracklistRenderer.captionTracks || [];
    }

    if (!tracks || tracks.length === 0) return null;
    
    // Choose track (Georgian preferred, English fallback, or first available)
    let selectedTrack = tracks.find(t => t.languageCode === 'ka' || t.languageCode === 'ka-GE') || 
                        tracks.find(t => t.languageCode === 'en' || (t.name && t.name.simpleText && t.name.simpleText.toLowerCase().includes('english'))) || 
                        tracks[0];
                        
    if (!selectedTrack || !selectedTrack.baseUrl) return null;
    
    try {
        const xmlResponse = await fetch(selectedTrack.baseUrl);
        const xmlText = await xmlResponse.text();

        // Parse XML
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, "text/xml");
        const textElements = xmlDoc.getElementsByTagName("text");

        let transcriptLines = [];
        for (let i = 0; i < textElements.length; i++) {
            let text = textElements[i].textContent;
            // Decode HTML entities
            const decodedText = new DOMParser().parseFromString(`<!doctype html><body>${text}`, 'text/html').body.textContent;
            transcriptLines.push(decodedText.trim());
        }

        return transcriptLines.join('\n');
    } catch(error) {
        console.error("Error fetching or parsing XML:", error);
        return null;
    }
}

// Auto-execute when injected by chrome.scripting.executeScript
(async () => {
    return await extractYouTubeTranscriptWithRetry();
})();
