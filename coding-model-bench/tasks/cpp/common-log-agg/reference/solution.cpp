// Reference solution for common-log-agg.
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

struct Service {
    long long errors = 0;
    std::vector<long long> latencies;
};

struct Row {
    std::string name;
    long long count, errors, rate, p95;
};

static std::vector<std::string_view> split_fields(std::string_view line) {
    std::vector<std::string_view> fields;
    std::size_t pos = 0;
    while (pos < line.size()) {
        if (line[pos] == ' ') {
            ++pos;
            continue;
        }
        std::size_t end = line.find(' ', pos);
        if (end == std::string_view::npos) end = line.size();
        fields.push_back(line.substr(pos, end - pos));
        pos = end;
    }
    return fields;
}

static bool is_level(std::string_view s) {
    return s == "DEBUG" || s == "INFO" || s == "WARN" || s == "ERROR";
}

// Digits only: std::stoi would also accept "+5" and "12ms".
static std::optional<long long> parse_latency(std::string_view s) {
    long long value = 0;
    for (char c : s) {
        if (c < '0' || c > '9') return std::nullopt;
        value = value * 10 + (c - '0');
    }
    return value;
}

int main() {
    std::ios::sync_with_stdio(false);

    std::unordered_map<std::string, Service> services;
    long long valid = 0, invalid = 0;
    std::string line;
    while (std::getline(std::cin, line)) {
        const auto fields = split_fields(line);
        if (fields.empty()) continue;
        std::optional<long long> latency;
        if (fields.size() >= 4 && is_level(fields[1])) latency = parse_latency(fields[3]);
        if (!latency) {
            ++invalid;
            continue;
        }
        ++valid;
        Service& service = services[std::string(fields[2])];
        service.latencies.push_back(*latency);
        if (fields[1] == "ERROR") ++service.errors;
    }

    std::vector<Row> rows;
    rows.reserve(services.size());
    for (auto& [name, service] : services) {
        std::sort(service.latencies.begin(), service.latencies.end());
        const long long count = static_cast<long long>(service.latencies.size());
        const long long rank = (95 * count + 99) / 100;  // ceil(0.95 * count) without floats
        rows.push_back({name, count, service.errors, service.errors * 10000 / count,
                        service.latencies[static_cast<std::size_t>(rank - 1)]});
    }
    std::sort(rows.begin(), rows.end(), [](const Row& a, const Row& b) {
        return a.rate != b.rate ? a.rate > b.rate : a.name < b.name;
    });

    for (const Row& row : rows) {
        std::cout << row.name << ' ' << row.count << ' ' << row.errors << ' ' << row.rate / 100 << '.'
                  << (row.rate % 100 < 10 ? "0" : "") << row.rate % 100 << ' ' << row.p95 << '\n';
    }
    std::cout << "valid=" << valid << " invalid=" << invalid << '\n';
    return 0;
}
