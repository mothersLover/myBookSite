package site;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.http.HttpMethod;
import jakarta.servlet.DispatcherType;

@SpringBootApplication
public class Application {
    public static void main(String[] args) {
        SpringApplication.run(Application.class, args);
    }

    @Bean
    UserDetailsService admin(@Value("${ADMIN_PASSWORD}") String password) {
        return new InMemoryUserDetailsManager(User.withUsername("admin")
                .password("{bcrypt}" + new BCryptPasswordEncoder().encode(password))
                .roles("ADMIN").build());
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
        return http.csrf(csrf -> csrf.ignoringRequestMatchers("/visit"))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.POST,"/visit").permitAll()
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers("/admin", "/admin/**", "/admin.js").hasRole("ADMIN")
                .requestMatchers(HttpMethod.GET, PUBLIC).permitAll()
                .requestMatchers(HttpMethod.HEAD, PUBLIC).permitAll()
                .anyRequest().denyAll())
            .headers(headers -> headers.contentSecurityPolicy(csp -> csp.policyDirectives(
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
                "img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")))
            .formLogin(login -> login.loginPage("/login").defaultSuccessUrl("/admin", true).permitAll())
            .logout(logout -> logout.logoutSuccessUrl("/"))
            .build();
    }

    private static final String[] PUBLIC = {
        "/", "/books/{id}", "/books/{id}/download/{format}", "/cycles/{id}", "/read/{id}",
        "/news", "/news/{id}", "/videos", "/videos/{id}", "/media/{id}/{variant}",
        "/cards/{section}/{id}.jpg", "/rss", "/rss.xml", "/sitemap.xml", "/robots.txt",
        "/admin.css", "/site.css", "/*.woff2", "/*.woff", "/square.jpg", "/favicon.ico",
        "/slides.js", "/share.js", "/reader-init.js", "/reader.js", "/resume.js", "/places.js", "/stats.js"
    };
}
