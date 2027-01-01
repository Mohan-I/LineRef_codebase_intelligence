package com.lineref;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;

@SpringBootApplication
@EnableAsync
public class LineRefApplication {

    public static void main(String[] args) {
        SpringApplication.run(LineRefApplication.class, args);
    }
}
