package com.amnex.uc61.service;

import com.amnex.uc61.security.Digests;
import com.amnex.uc61.web.ApiException;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.util.Base64;
import java.util.Iterator;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import org.springframework.http.HttpStatus;

/**
 * Checks every uploaded photo before it is used, without any AI:
 *  - it must really be a picture (JPG, PNG or WebP), whatever the file is called;
 *  - it must not be larger than about 5 MB;
 *  - it must be large enough to show something;
 *  - it must not be blank or completely dark.
 * A photo that fails is sent back to the person with the reason. Whether the photo shows relief items is
 * judged afterwards by the approved AI model, when one is connected.
 */
public final class PhotoCheck {
    private static final int MAX_CHARS = 7_200_000;
    private static final int MIN_SIDE = 120;
    private static final long MAX_PIXELS = 40_000_000L;
    private static final double BLANK_SPREAD = 5.0;

    static {
        ImageIO.setUseCache(false);
    }

    private PhotoCheck() {
    }

    public record Photo(byte[] bytes, String mime, String sha256, int width, int height) {
        public String base64() {
            return Base64.getEncoder().encodeToString(bytes);
        }
    }

    public static Photo read(String raw, String what) {
        String value = raw == null ? "" : raw.trim();
        int comma = value.indexOf(',');
        if (value.startsWith("data:") && comma > 0) {
            value = value.substring(comma + 1);
        }
        if (value.isEmpty()) {
            throw bad("Please attach " + what);
        }
        if (value.length() > MAX_CHARS) {
            throw bad("The photo is too large. Please use a photo smaller than 5 MB.");
        }
        byte[] bytes;
        try {
            bytes = Base64.getMimeDecoder().decode(value);
        } catch (IllegalArgumentException e) {
            throw bad("The photo could not be read. Please try another photo.");
        }
        String mime = sniff(bytes);
        if (mime == null) {
            throw bad("This file is not a photo. Please attach a JPG, PNG or WebP picture.");
        }
        int[] size = {0, 0};
        if (!mime.equals("image/webp")) {
            analyse(bytes, size);
        }
        return new Photo(bytes, mime, Digests.sha256Hex(bytes), size[0], size[1]);
    }

    /** The real type of the file, read from its first bytes. */
    static String sniff(byte[] b) {
        if (b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (b.length > 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') {
            return "image/png";
        }
        if (b.length > 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
            return "image/webp";
        }
        return null;
    }

    private static void analyse(byte[] bytes, int[] size) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (in == null) {
                return;
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                return;
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                int w = reader.getWidth(0);
                int h = reader.getHeight(0);
                size[0] = w;
                size[1] = h;
                if (w < MIN_SIDE || h < MIN_SIDE) {
                    throw bad("The photo is too small to show anything (" + w + " x " + h
                            + "). Please take a clearer photo.");
                }
                if ((long) w * h > MAX_PIXELS) {
                    throw bad("The photo is too large. Please use a smaller photo.");
                }
                // Only a small version is decoded, so a huge picture cannot use up the server's memory.
                ImageReadParam param = reader.getDefaultReadParam();
                int step = Math.max(1, Math.min(w, h) / 64);
                param.setSourceSubsampling(step, step, 0, 0);
                BufferedImage small = reader.read(0, param);
                if (small != null && looksBlank(small)) {
                    throw bad("The photo looks blank or completely dark. Please take it again with the items"
                            + " clearly visible.");
                }
            } finally {
                reader.dispose();
            }
        } catch (ApiException e) {
            throw e;
        } catch (Exception | LinkageError e) {
            // An unusual picture format that Java cannot open: accept it and let people judge it.
        }
    }

    /** True when all parts of the picture have almost the same brightness. */
    static boolean looksBlank(BufferedImage img) {
        long n = 0;
        double sum = 0;
        double sumSq = 0;
        for (int y = 0; y < img.getHeight(); y++) {
            for (int x = 0; x < img.getWidth(); x++) {
                int rgb = img.getRGB(x, y);
                int lum = (((rgb >> 16) & 0xFF) * 299 + ((rgb >> 8) & 0xFF) * 587 + (rgb & 0xFF) * 114) / 1000;
                sum += lum;
                sumSq += (double) lum * lum;
                n++;
            }
        }
        if (n == 0) {
            return true;
        }
        double mean = sum / n;
        return Math.sqrt(Math.max(0, sumSq / n - mean * mean)) < BLANK_SPREAD;
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
