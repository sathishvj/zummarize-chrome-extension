/**
 * @class SummarizerAPI
 * A reusable module to interact with the Chrome built-in Summarizer API.
 * This class encapsulates the logic for checking API availability,
 * managing the model, and generating summaries. It uses a callback-based
 * system to communicate status and progress, making it easy to integrate
 * with any user interface.
 *
 * @example
 * const summarizerUI = {
 * updateApiStatus: (status, text) => { console.log(`API Status: ${status} - ${text}`); },
 * updateModelStatus: (text) => { console.log(`Model Status: ${text}`); },
 * updateProgress: (percentage) => { console.log(`Download: ${percentage}%`); },
 * };
 *
 * const api = new SummarizerAPI(summarizerUI);
 *
 * // Check for API and model
 * await api.checkApiAndModel();
 *
 * // If model is downloadable, create it
 * if (api.getModelStatus() === 'downloadable') {
 * await api.createSummarizer();
 * }
 *
 * // Once ready, perform summarization
 * if (api.isReady()) {
 * const summary = await api.summarize('Your long text here...', { type: 'key-points' });
 * console.log(summary);
 * }
 */
class SummarizerAPI {
    /**
     * The summarizer instance, once created.
     * @private
     */
    #summarizer = null;

    /**
     * The current status of the model ('unknown', 'unavailable', 'available', 'downloadable', 'downloading').
     * @private
     */
    #modelStatus = 'unknown';

    /**
     * Callbacks for updating the UI.
     * @private
     */
    #callbacks = {};

    /**
     * Creates an instance of the SummarizerAPI manager.
     * @param {object} [callbacks={}] - An object containing callback functions for UI updates.
     * @param {function(string, string): void} [callbacks.onApiStatusUpdate] - Called when the API's support status changes. Receives status ('success', 'danger') and text.
     * @param {function(string): void} [callbacks.onModelStatusUpdate] - Called with text updates about the model's state.
     * @param {function(number): void} [callbacks.onProgressUpdate] - Called during model download. Receives percentage (0-100).
     */
    constructor(callbacks = {}) {
        this.#callbacks = {
            onApiStatusUpdate: callbacks.onApiStatusUpdate ?? (() => {}),
            onModelStatusUpdate: callbacks.onModelStatusUpdate ?? (() => {}),
            onProgressUpdate: callbacks.onProgressUpdate ?? (() => {}),
        };
    }

    /**
     * Checks if the Summarizer API is supported and what the model's status is.
     * This is the primary entry point to determine if the API can be used.
     */
    async checkApiAndModel() {
        this.#callbacks.onModelStatusUpdate('Checking for API support...');
        if (!('Summarizer' in self)) {
            this.#callbacks.onApiStatusUpdate('danger', 'Not Supported');
            this.#callbacks.onModelStatusUpdate('This browser does not support the Summarizer API.');
            this.#modelStatus = 'unavailable';
            return;
        }

        this.#callbacks.onApiStatusUpdate('success', 'Supported');
        this.#callbacks.onModelStatusUpdate('API supported. Checking model availability...');

        try {
            const availability = await Summarizer.availability();
            this.#handleModelAvailability(availability);
        } catch (error) {
            console.error("Error checking model availability:", error);
            this.#callbacks.onModelStatusUpdate(`Error: ${error.message}`);
            this.#callbacks.onApiStatusUpdate('danger', 'Error');
            this.#modelStatus = 'unavailable';
        }
    }

    /**
     * Handles the availability status returned by the API.
     * @private
     * @param {string} availability - The status string from `Summarizer.availability()`.
     */
    #handleModelAvailability(availability) {
        this.#modelStatus = availability;
        switch (availability) {
            case 'available':
                this.#callbacks.onModelStatusUpdate('Model is downloaded and ready to use.');
                // Automatically create an instance if not already present
                if (!this.#summarizer) this.createSummarizer();
                break;
            case 'downloadable':
                this.#callbacks.onModelStatusUpdate('You need to download the summarizer model. Your device meets the requirements.');
                break;
            case 'downloading':
                this.#callbacks.onModelStatusUpdate('Model is currently downloading. Monitoring progress...');
                 // Automatically create an instance to attach progress listener
                if (!this.#summarizer) this.createSummarizer();
                break;
            case 'unavailable':
                this.#callbacks.onModelStatusUpdate(
                  "Summarizer model is unavailable for your device. Minimum requirements... Chrome: v138 or higher. OS: Windows 10/11, macOS 13+, or Linux. Storage:>22 GB free. GPU: > 4GB VRAM."
                );
                this.#callbacks.onApiStatusUpdate('danger', 'Unavailable');
                break;
        }
    }

    /**
     * Creates the summarizer instance. If the model is not on the device,
     * this will trigger the download.
     * @returns {Promise<boolean>} A promise that resolves to true if creation was successful, false otherwise.
     */
    async createSummarizer() {
        if (!('Summarizer' in self)) {
            this.#callbacks.onModelStatusUpdate('Summarizer API not supported.');
            return false;
        }

        this.#callbacks.onModelStatusUpdate('Initializing model creation...');

        try {
            this.#summarizer = await Summarizer.create({
                monitor: (m) => {
                    m.addEventListener('downloadprogress', (e) => {
                        this.#callbacks.onModelStatusUpdate('Downloading model...');
                        // e.loaded is a value between 0 and 1
                        const percentage = e.loaded * 100;
                        this.#callbacks.onProgressUpdate(percentage);
                    });
                }
            });

            this.#modelStatus = 'available';
            this.#callbacks.onModelStatusUpdate('Model is ready.');
            return true;

        } catch (error) {
            console.error('Error creating summarizer:', error);
            this.#callbacks.onModelStatusUpdate(`Error during model creation: ${error.message}`);
            this.#callbacks.onApiStatusUpdate('danger', 'Error');
            this.#summarizer = null;
            return false;
        }
    }

    /**
     * Generates a summary for the given text.
     * @param {string} text - The text to summarize.
     * @param {object} [options={}] - Configuration for the summary.
     * @param {string} [options.type='key-points'] - The type of summary ('key-points', 'tldr', 'teaser', 'headline').
     * @param {string} [options.length='medium'] - The desired length ('short', 'medium', 'long').
     * @param {string} [options.format='markdown'] - The output format ('markdown', 'plain-text').
     * @returns {Promise<string|null>} A promise that resolves with the summary string, or null if an error occurs.
     */
    async summarize(text, options = {}) {
        if (!this.isReady()) {
            const message = 'Summarizer is not ready. Please check model status and download if necessary.';
            console.error(message);
            this.#callbacks.onModelStatusUpdate(message);
            return null;
        }

        if (!text || !text.trim()) {
            console.error('Input text cannot be empty.');
            return null;
        }

        const validTypes = ['tldr', 'teaser', 'key-points', 'headline'];
        const validLengths = ['short', 'medium', 'long'];
        const validFormats = ['markdown', 'plain-text'];

        const summaryOptions = {
          type: validTypes.includes(options.type) ? options.type : "key-points",
          length: validLengths.includes(options.length)
            ? options.length
            : "medium",
          format: validFormats.includes(options.format)
            ? options.format
            : "markdown",
          expectedInputLanguages: ["en-US"],
          outputLanguage: "en-US",
        };

        try {
            const summary = await this.#summarizer.summarize(text, summaryOptions);
            return summary;

        } catch (error) {
            console.error('Error during summarization:', error);
            this.#callbacks.onModelStatusUpdate(`An error occurred during summarization: ${error.message}`);
            return null;
        }
    }

    /**
     * Provides information on how the model is deleted.
     * The API does not offer a direct deletion method.
     * @returns {string} An informational string about model deletion.
     */
    getDeletionInfo() {
        return "The Summarizer API does not provide a manual 'delete' function. The model is managed by Chrome and will be automatically deleted if your device's available storage space falls below 10 GB. To manually clear it, you would need to clear your Chrome profile data.";
    }

    /**
     * Checks if the summarizer is initialized and ready to use.
     * @returns {boolean} True if the summarizer is ready.
     */
    isReady() {
        return !!this.#summarizer && this.#modelStatus === 'available';
    }

    /**
     * Gets the current status of the model.
     * @returns {string} The current model status.
     */
    getModelStatus() {
        return this.#modelStatus;
    }
}
