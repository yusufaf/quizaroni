import jsPDF from 'jspdf';
import { Studyset, Card, PrintConfig, CardFileMetadata } from 'shared/types';
import { imagesOn } from 'shared/utilities/cardFiles';
import { creditsOf, creditText } from '../creditList';
import {
    drawCanvasText,
    measureCanvasText,
    type TextStyle,
    toStandardFontText,
    wrapMeasured,
} from './canvasText';
import { ImageLoader } from './imageLoader';

export type CreditLabels = {
    title: string;
    resized: string;
    card: (cardNumber: number) => string;
};

/**
 * BasePdfGenerator - Abstract base class for PDF generation
 * Provides shared utilities for color conversion, text handling, and image embedding
 */
export abstract class BasePdfGenerator {
    protected imageLoader = new ImageLoader();
    private readonly printedURLs = new Set<string>();

    /**
     * Generate PDF document from studyset data
     * Must be implemented by subclasses
     */
    abstract generate(
        studyset: Studyset,
        cards: Card[],
        settings: PrintConfig
    ): Promise<jsPDF>;

    // #region Color Utilities

    /**
     * Convert hex color to RGB values
     */
    protected hexToRgb(hex: string): { r: number; g: number; b: number } {
        // Remove # if present
        const cleanHex = hex.replace('#', '');

        // Parse hex values
        const r = parseInt(cleanHex.substring(0, 2), 16);
        const g = parseInt(cleanHex.substring(2, 4), 16);
        const b = parseInt(cleanHex.substring(4, 6), 16);

        return { r, g, b };
    }

    /**
     * Set text color from hex value
     */
    protected setTextColor(doc: jsPDF, hexColor: string): void {
        try {
            const { r, g, b } = this.hexToRgb(hexColor);
            doc.setTextColor(r, g, b);
        } catch (error) {
            console.error('Invalid hex color:', hexColor);
            doc.setTextColor(0, 0, 0); // Fallback to black
        }
    }

    /**
     * Fill entire page with background color
     */
    protected fillPageBackground(doc: jsPDF, hexColor: string): void {
        try {
            const { r, g, b } = this.hexToRgb(hexColor);
            doc.setFillColor(r, g, b);
            doc.rect(
                0,
                0,
                doc.internal.pageSize.getWidth(),
                doc.internal.pageSize.getHeight(),
                'F'
            );
        } catch (error) {
            console.error('Invalid background color:', hexColor);
        }
    }

    /**
     * Set fill color from hex value
     */
    protected setFillColor(doc: jsPDF, hexColor: string): void {
        try {
            const { r, g, b } = this.hexToRgb(hexColor);
            doc.setFillColor(r, g, b);
        } catch (error) {
            console.error('Invalid fill color:', hexColor);
            doc.setFillColor(255, 255, 255); // Fallback to white
        }
    }

    // #endregion

    // #region Text Utilities

    private textStyle(doc: jsPDF): TextStyle {
        const { fontStyle } = doc.getFont();
        return {
            fontSize: doc.getFontSize(),
            bold: fontStyle.includes('bold'),
            italic: fontStyle.includes('italic'),
            color: doc.getTextColor(),
        };
    }

    /**
     * Wrap text in any script to fit within max width, in the current font.
     * Returns array of lines
     */
    protected wrapText(doc: jsPDF, text: string, maxWidth: number): string[] {
        return text
            .normalize('NFC')
            .replaceAll('\t', '    ')
            .split(/\r\n?|\n/)
            .flatMap((line): string[] => {
                if (toStandardFontText(line) !== null) {
                    return doc.splitTextToSize(line, maxWidth);
                }
                const style = this.textStyle(doc);
                return wrapMeasured(line, maxWidth, (value) =>
                    measureCanvasText(value, style)
                );
            });
    }

    protected textWidth(doc: jsPDF, text: string): number {
        return toStandardFontText(text) === null
            ? measureCanvasText(text, this.textStyle(doc))
            : doc.getTextWidth(text.normalize('NFC'));
    }

    /**
     * Print one line in any script, in the current font and color. The
     * built-in PDF fonts only cover Western European text, so a line with
     * anything else is drawn as a picture.
     */
    protected drawText(
        doc: jsPDF,
        text: string,
        x: number,
        y: number,
        link?: string
    ): void {
        const standard = toStandardFontText(text);
        if (standard !== null) {
            if (link) doc.textWithLink(standard, x, y, { url: link });
            else doc.text(standard, x, y);
            return;
        }
        const style = this.textStyle(doc);
        const { dataURL, width, height } = drawCanvasText(text, style);
        // Uncompressed, each line would take hundreds of kilobytes.
        doc.addImage(
            dataURL,
            'PNG',
            x,
            y - style.fontSize,
            width,
            height,
            undefined,
            'FAST'
        );
    }

    /**
     * Center text horizontally on page
     */
    protected centerText(doc: jsPDF, text: string, y: number): void {
        const pageWidth = doc.internal.pageSize.getWidth();
        const textWidth = this.textWidth(doc, text);
        const x = (pageWidth - textWidth) / 2;
        this.drawText(doc, text, x, y);
    }

    /**
     * Center multiline text horizontally on page
     */
    protected centerMultilineText(
        doc: jsPDF,
        lines: string[],
        startY: number,
        lineHeight: number = 20
    ): number {
        const pageWidth = doc.internal.pageSize.getWidth();
        let y = startY;

        lines.forEach((line) => {
            const textWidth = this.textWidth(doc, line);
            const x = (pageWidth - textWidth) / 2;
            this.drawText(doc, line, x, y);
            y += lineHeight;
        });

        return y;
    }

    /**
     * Render text within a box with automatic wrapping
     */
    protected renderTextInBox(
        doc: jsPDF,
        text: string,
        x: number,
        y: number,
        maxWidth: number
    ): number {
        const lines = this.wrapText(doc, text, maxWidth);
        const lineHeight = doc.getLineHeight() / doc.internal.scaleFactor;

        lines.forEach((line, index) => {
            this.drawText(doc, line, x, y + index * lineHeight);
        });

        return y + lines.length * lineHeight;
    }

    // #endregion

    // #region Image Utilities

    /**
     * Embed images associated with a specific field (term/definition)
     * Returns the Y position after rendering all images
     */
    protected async embedImages(
        doc: jsPDF,
        files: CardFileMetadata[],
        association: 'term' | 'definition',
        startY: number,
        maxWidth: number = 200,
        maxHeight: number = 200
    ): Promise<number> {
        const associatedFiles = imagesOn(files, association);

        if (associatedFiles.length === 0) {
            return startY;
        }

        let currentY = startY;
        const pageWidth = doc.internal.pageSize.getWidth();

        for (const file of associatedFiles) {
            try {
                const dataURL = await this.imageLoader.loadImageAsDataURL(
                    file.signedURL
                );

                if (!dataURL) continue;

                const dimensions =
                    await this.imageLoader.getImageDimensions(dataURL);
                const scaled = this.imageLoader.calculateScaledDimensions(
                    dimensions.width,
                    dimensions.height,
                    maxWidth,
                    maxHeight
                );

                // Center image horizontally
                const x = (pageWidth - scaled.width) / 2;

                doc.addImage(
                    dataURL,
                    'JPEG',
                    x,
                    currentY,
                    scaled.width,
                    scaled.height
                );

                this.printedURLs.add(file.signedURL);

                currentY += scaled.height + 10; // Add spacing after image
            } catch (error) {
                console.error('Failed to embed image:', error);
                // Continue with next image
            }
        }

        return currentY;
    }

    /**
     * Embed image at specific coordinates with max dimensions
     */
    protected async embedImageAt(
        doc: jsPDF,
        url: string,
        x: number,
        y: number,
        maxWidth: number,
        maxHeight: number
    ): Promise<number> {
        try {
            const dataURL = await this.imageLoader.loadImageAsDataURL(url);
            if (!dataURL) return 0;

            const dimensions =
                await this.imageLoader.getImageDimensions(dataURL);
            const scaled = this.imageLoader.calculateScaledDimensions(
                dimensions.width,
                dimensions.height,
                maxWidth,
                maxHeight
            );

            doc.addImage(dataURL, 'JPEG', x, y, scaled.width, scaled.height);
            this.printedURLs.add(url);

            return scaled.height;
        } catch (error) {
            console.error('Failed to embed image:', error);
            return 0;
        }
    }

    // #endregion

    // #region Image Credits

    /**
     * Add a page crediting the images generate() managed to print.
     * Does nothing when none of them needs credit.
     */
    addImageCredits(doc: jsPDF, cards: Card[], labels: CreditLabels): void {
        const credits = creditsOf(cards).filter(({ fileURL }) =>
            this.printedURLs.has(fileURL)
        );
        if (credits.length === 0) return;

        const margin = 40;
        const width = doc.internal.pageSize.getWidth() - margin * 2;
        doc.addPage();
        let y = margin + 10;
        const addText = (text: string, fontSize: number, link?: string) => {
            y = this.renderAnyText(doc, text, margin, y, width, fontSize, link);
        };

        addText(labels.title, 16);
        addText(labels.resized, 10);
        for (const { cardNumber, credit } of credits) {
            y += 8;
            addText(`${labels.card(cardNumber)}: ${creditText(credit)}`, 10);
            for (const url of [credit.licenseUrl, credit.sourceUrl]) {
                // Percent-encoded, so the built-in font can print it.
                if (url) addText(new URL(url).href, 9, url);
            }
        }
    }

    /** Render wrapped text, adding pages as needed. */
    private renderAnyText(
        doc: jsPDF,
        text: string,
        x: number,
        startY: number,
        maxWidth: number,
        fontSize: number,
        link?: string
    ): number {
        const lineHeight = fontSize * 1.4;
        let y = startY;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fontSize);
        doc.setTextColor(0, 0, 0);

        for (const line of this.wrapText(doc, text, maxWidth)) {
            y = this.checkPageSpace(doc, y, lineHeight);
            this.drawText(doc, line, x, y, link);
            y += lineHeight;
        }
        return y;
    }

    // #endregion

    // #region Terminology Utilities

    /**
     * Get label terminology for card numbering
     * e.g., "Card", "Question", "Item"
     */
    protected getLabelTerminology(studyset: Studyset): string {
        const labelTerminology = studyset.metadata?.customLabelTerminology;

        if (!labelTerminology || labelTerminology === 'default') {
            return 'Card';
        }

        return labelTerminology;
    }

    // #endregion

    // #region Category Utilities

    /**
     * Render category chips/badges
     */
    protected renderCategories(
        doc: jsPDF,
        categories: string[],
        x: number,
        y: number,
        maxWidth: number
    ): number {
        if (categories.length === 0) return y;

        const fontSize = 10;
        const padding = 4;
        const chipHeight = fontSize + padding * 2;
        const gap = 6;

        doc.setFontSize(fontSize);
        doc.setTextColor(100, 100, 100);

        let currentX = x;
        let currentY = y;

        categories.forEach((category) => {
            const textWidth = this.textWidth(doc, category);
            const chipWidth = textWidth + padding * 2;

            // Check if chip fits on current line
            if (currentX + chipWidth > x + maxWidth) {
                currentX = x;
                currentY += chipHeight + gap;
            }

            // Draw chip background
            doc.setFillColor(240, 240, 240);
            doc.roundedRect(
                currentX,
                currentY,
                chipWidth,
                chipHeight,
                2,
                2,
                'F'
            );

            // Draw text
            this.drawText(doc, category, currentX + padding, currentY + fontSize);

            currentX += chipWidth + gap;
        });

        return currentY + chipHeight + 10;
    }

    // #endregion

    // #region Page Utilities

    /**
     * Check if content fits on current page, add new page if needed
     */
    protected checkPageSpace(
        doc: jsPDF,
        currentY: number,
        requiredHeight: number,
        margin: number = 40
    ): number {
        const pageHeight = doc.internal.pageSize.getHeight();

        if (currentY + requiredHeight > pageHeight - margin) {
            doc.addPage();
            return margin; // Return top margin for new page
        }

        return currentY;
    }

    /**
     * Render studyset header (title and description)
     */
    protected renderHeader(
        doc: jsPDF,
        studyset: Studyset,
        startY: number = 40
    ): number {
        let y = startY;

        // Title
        doc.setFontSize(18);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(0, 0, 0);
        this.centerText(doc, studyset.title, y);
        y += 20;

        // Description
        if (studyset.description) {
            doc.setFontSize(12);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(100, 100, 100);
            const descLines = this.wrapText(
                doc,
                studyset.description,
                doc.internal.pageSize.getWidth() - 80
            );
            y = this.centerMultilineText(doc, descLines, y, 15);
            y += 10;
        }

        return y;
    }

    // #endregion
}
