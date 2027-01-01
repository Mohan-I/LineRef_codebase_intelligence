package com.lineref.domain;

public enum SymbolKind {
    function,
    method,
    class_,
    interface_,
    type,
    config,
    doc_section,
    endpoint,
    module;

    public String wire() {
        return switch (this) {
            case class_ -> "class";
            case interface_ -> "interface";
            default -> name();
        };
    }

    public static SymbolKind fromWire(String value) {
        if (value == null) return module;
        return switch (value) {
            case "class" -> class_;
            case "interface" -> interface_;
            default -> {
                try {
                    yield SymbolKind.valueOf(value);
                } catch (IllegalArgumentException e) {
                    yield module;
                }
            }
        };
    }
}
