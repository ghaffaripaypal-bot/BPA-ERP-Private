package com.evotecmed.bpaerp;

final class ExportFile {
    private ExportFile() {}

    static String name(String value) {
        String clean = value.replaceAll("[/\\\\\\p{Cntrl}\\u202A-\\u202E\\u2066-\\u2069]", "_").trim();
        if (clean.isEmpty() || clean.equals(".") || clean.equals("..")) return "BPA-ERP";
        if (clean.codePointCount(0, clean.length()) <= 120) return clean;
        int extension = clean.lastIndexOf('.');
        if (extension > 0 && clean.length() - extension <= 12) {
            return clean.substring(0, clean.offsetByCodePoints(0, 108)) + clean.substring(extension);
        }
        return clean.substring(0, clean.offsetByCodePoints(0, 120));
    }

    static String mime(String value) {
        if (value == null) return "application/octet-stream";
        String type = value.split(";", 2)[0].trim();
        return type.matches("[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+") ? type : "application/octet-stream";
    }
}
