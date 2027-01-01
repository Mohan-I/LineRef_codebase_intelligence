package com.lineref.api;

import com.lineref.dto.ApiDtos;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.NoSuchElementException;

@RestControllerAdvice
public class ApiExceptionHandler {

    @ExceptionHandler(NoSuchElementException.class)
    public ResponseEntity<ApiDtos.ErrorResponse> notFound(NoSuchElementException e) {
        return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse(e.getMessage() == null ? "Not found" : e.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiDtos.ErrorResponse> badRequest(MethodArgumentNotValidException e) {
        String msg = e.getBindingResult().getFieldErrors().stream().findFirst()
                .map(err -> err.getField() + " " + err.getDefaultMessage())
                .orElse("Invalid request");
        return ResponseEntity.badRequest().body(new ApiDtos.ErrorResponse(msg));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiDtos.ErrorResponse> badArg(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(new ApiDtos.ErrorResponse(e.getMessage()));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiDtos.ErrorResponse> generic(Exception e) {
        String msg = e.getMessage() == null ? "Internal server error" : e.getMessage();
        return ResponseEntity.status(500).body(new ApiDtos.ErrorResponse(msg));
    }
}
